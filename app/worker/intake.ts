/** Makes runs from papers. Starting the work is up to the caller: `RunRunner.start`. */
import { nanoid } from "nanoid"
import PostalMime from "postal-mime"
import { z } from "zod"
import type { RunMode, RunSource, Verdict } from "../shared/types"
import { sha256 } from "./auth"
import { now, testFiles, type StoredWorkflow, type TestRow } from "./db"
import { Refusal } from "./errors"
import {
  checkPapers,
  dropPapers,
  storePapers,
  type Paper,
  type StoredPaper,
} from "./papers"
import { releasePages, reservePages } from "./settings"

/** The delivery that answers the person who sent an email. Not an action id: those come from the workflow. */
export const REPLY = "@reply"

export interface NewRun {
  id?: string
  workflow: StoredWorkflow
  mode: RunMode
  source: RunSource
  expected?: Verdict | null
  testCaseId?: string
  /** The same key gives the first run again. */
  dedupeKey?: string | null
  /** The approved sender who gets the result by email. */
  replyTo?: string
}

const dedupeHash = (run: NewRun) =>
  run.dedupeKey ? sha256(`${run.source}:${run.dedupeKey}`) : null
const firstRun = (env: Env, workflowId: string, key: string) =>
  env.DB.prepare("SELECT id FROM runs WHERE workflow_id = ? AND dedupe_key = ?")
    .bind(workflowId, key)
    .first<string>("id")

/** Checks everything before anything is counted or stored. Gives the id of the run. */
export async function createRun(
  env: Env,
  papers: Paper[],
  run: NewRun
): Promise<string> {
  const key = await dedupeHash(run)
  const first = key && (await firstRun(env, run.workflow.id, key))
  if (first) return first
  const checked = await checkPapers(run.workflow.definition, papers)
  await reservePages(env, checked.length)
  let stored: StoredPaper[] = []
  try {
    stored = await storePapers(env, checked)
    const id = run.id ?? nanoid()
    await env.DB.batch(
      insertRun(env, { ...run, id }, key, stored, stored.length, now())
    )
    return id
  } catch (error) {
    await releasePages(env, checked.length)
    await dropPapers(
      env,
      stored.map((f) => f.id)
    )
    // Two requests with the same key at the same moment: the other one was first
    const other = key && (await firstRun(env, run.workflow.id, key))
    if (other) return other
    throw error
  }
}

/** Runs saved test papers with the current rule: all of them, or none when the daily limit is too low. */
export async function createTestRuns(
  env: Env,
  workflow: StoredWorkflow,
  tests: TestRow[]
): Promise<string[]> {
  const files = tests.map(testFiles)
  const ids = JSON.stringify(files.flat().map((f) => f.id))
  const { results } = await env.DB.prepare(
    "SELECT id, pages FROM files WHERE id IN (SELECT value FROM json_each(?))"
  )
    .bind(ids)
    .all<{ id: string; pages: number | null }>()
  const pagesOf = new Map(results.map((f) => [f.id, f.pages ?? 1]))
  const pages = files.map((list) =>
    list.reduce((n, f) => n + (pagesOf.get(f.id) ?? 1), 0)
  )
  const total = pages.reduce((a, b) => a + b, 0)
  if (!total) return []
  await reservePages(env, total)

  const kinds = new Set(workflow.definition.documents.map((d) => d.key))
  const start = Date.now()
  const runs = tests.map((test, i) => {
    const id = nanoid()
    const run = {
      id,
      workflow,
      mode: "test",
      source: "website",
      expected: test.expected,
      testCaseId: test.id,
    } as const
    // The rule may have lost a kind of paper since the test was saved
    const papers = files[i].map((f) => ({
      ...f,
      document: f.document && kinds.has(f.document) ? f.document : null,
    }))
    // A list of runs is paged by time, so no two get the same
    return {
      id,
      rows: insertRun(
        env,
        run,
        null,
        papers,
        pages[i],
        new Date(start + i).toISOString()
      ),
    }
  })
  try {
    await env.DB.batch(runs.flatMap((r) => r.rows))
  } catch (error) {
    await releasePages(env, total)
    throw error
  }
  return runs.map((r) => r.id)
}

function insertRun(
  env: Env,
  run: NewRun & { id: string },
  key: string | null,
  papers: StoredPaper[],
  pages: number,
  at: string
): D1PreparedStatement[] {
  const rows = [
    env.DB.prepare(
      `INSERT INTO runs (id, workflow_id, version, mode, source, expected, test_case_id, dedupe_key, pages, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      run.id,
      run.workflow.id,
      run.workflow.version,
      run.mode,
      run.source,
      run.expected ?? null,
      run.testCaseId ?? null,
      key,
      pages,
      at
    ),
    env.DB.prepare(
      `INSERT INTO run_files (run_id, file_id, position, document)
       SELECT ?1, value ->> 'id', key, value ->> 'document' FROM json_each(?2)`
    ).bind(run.id, JSON.stringify(papers)),
  ]
  if (run.replyTo)
    rows.push(
      env.DB.prepare(
        "INSERT INTO deliveries (id, run_id, action_id, type, target, status, updated_at) VALUES (?, ?, ?, 'email', ?, 'pending', ?)"
      ).bind(nanoid(), run.id, REPLY, run.replyTo, at)
    )
  return rows
}

// ---------------------------------------------------------------- heavy bodies, read inside the Durable Object
const MAX_JSON = 20 * 1024 * 1024
const TOO_LONG = new Refusal(
  413,
  "too_large",
  "This is too much for JSON. Send the files as multipart form data."
)
const JsonPapers = z.object({
  files: z.array(
    z.object({
      name: z.string().default("paper"),
      base64: z.string(),
      document: z.string().nullable().default(null),
    })
  ),
})

export async function papersFromJson(
  body: ReadableStream<Uint8Array>
): Promise<Paper[]> {
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of body) {
    size += chunk.byteLength
    if (size > MAX_JSON) throw TOO_LONG
    chunks.push(chunk)
  }
  try {
    const { files } = JsonPapers.parse(
      JSON.parse(Buffer.concat(chunks).toString())
    )
    // atob refuses what is not base64; Buffer alone would skip it silently
    return files.map(({ name, document, base64 }) => ({
      name,
      document,
      file: new Blob([Buffer.from(atob(base64), "latin1")]),
    }))
  } catch {
    throw new Refusal(
      400,
      "bad_request",
      'Send JSON like { "files": [{ "name": "form.pdf", "base64": "...", "document": "form" }] }.'
    )
  }
}

export async function papersFromEmail(
  raw: ReadableStream<Uint8Array>
): Promise<{ papers: Paper[]; messageId?: string }> {
  const mail = await PostalMime.parse(raw)
  return {
    messageId: mail.messageId,
    // Pictures shown inside the text, such as a logo in a signature, are not papers
    papers: mail.attachments
      .filter((a) => !a.related)
      .map((a) => ({
        name: a.filename ?? "paper",
        document: null,
        file: new Blob([a.content as ArrayBuffer]),
      })),
  }
}
