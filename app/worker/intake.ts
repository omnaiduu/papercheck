/** Makes runs from papers. Starting the work is up to the caller: `RunRunner.start`. */
import { nanoid } from "nanoid"
import PostalMime from "postal-mime"
import { z } from "zod"
import type { RunMode, RunSource, Verdict } from "../shared/types"
import { sha256 } from "./auth"
import { now, testFiles, type StoredWorkflow, type TestRow } from "./db"
import { choice, notLive, Refusal, VERDICTS } from "./errors"
import {
  checkPapers,
  dropPapers,
  hashSamples,
  storePapers,
  type Paper,
  type StoredPaper,
} from "./papers"
import { SAMPLES } from "./samples"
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
  /** Only sample papers, and an earlier reading of the same ones may be given again. */
  visitor?: boolean
  /** The approved sender who gets the result by email. */
  replyTo?: string
}

/** A visitor's key never gives a run of the owner, and the other way round. */
const dedupeHash = (run: NewRun) =>
  run.dedupeKey
    ? sha256(`${run.visitor ? "visitor" : run.source}:${run.dedupeKey}`)
    : null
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
  if (run.mode === "live" && run.workflow.status !== "live") throw notLive()
  const checked = await checkPapers(run.workflow.definition, papers)
  if (run.visitor) {
    const hashes = await hashSamples(checked)
    const known = await sameReading(env, run, checked, hashes)
    if (known) return known
    // Other visitors see this run, so it gets the names we know
    checked.forEach((p, i) => (p.name = SAMPLES.get(hashes[i])!))
  }
  await reservePages(env, checked.length)
  let stored: StoredPaper[] = []
  try {
    stored = await storePapers(env, checked)
    const id = run.id ?? nanoid()
    await env.DB.batch(
      insertRuns(env, [
        { ...run, id, key, papers: stored, pages: stored.length, at: now() },
      ])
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

/** A finished test of today with the same papers and rule. Not from another day: a rule may use the date. */
const sameReading = (
  env: Env,
  { workflow, expected }: NewRun,
  papers: Paper[],
  hashes: string[]
) =>
  env.DB.prepare(
    `SELECT id FROM runs r WHERE workflow_id = ?1 AND version = ?2 AND mode = 'test' AND status = 'done' AND review IS NULL
       AND expected IS ?3 AND created_at >= ?4 AND ?5 = (SELECT json_group_array(json_array(sha256, document)) FROM
         (SELECT f.sha256, rf.document FROM run_files rf JOIN files f ON f.id = rf.file_id WHERE rf.run_id = r.id ORDER BY rf.position))
     ORDER BY created_at DESC LIMIT 1`
  )
    .bind(
      workflow.id,
      workflow.version,
      expected ?? null,
      now().slice(0, 10),
      JSON.stringify(papers.map((p, i) => [hashes[i], p.document]))
    )
    .first<string>("id")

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
  const runs = tests.map((test, i) => ({
    id: nanoid(),
    workflow,
    mode: "test" as const,
    source: "website" as const,
    expected: test.expected,
    testCaseId: test.id,
    // The rule may have lost a kind of paper since the test was saved
    papers: files[i].map((f) => ({
      ...f,
      document: f.document && kinds.has(f.document) ? f.document : null,
    })),
    pages: pages[i],
    // A list of runs is paged by time, so no two get the same
    at: new Date(start + i).toISOString(),
  }))
  try {
    await env.DB.batch(insertRuns(env, runs))
  } catch (error) {
    await releasePages(env, total)
    throw error
  }
  return runs.map((r) => r.id)
}

type ReadyRun = NewRun & {
  id: string
  key?: string | null
  papers: StoredPaper[]
  pages: number
  at: string
}
/** The same few statements for one run and for many: the free plan allows 50 queries in one request. */
function insertRuns(env: Env, runs: ReadyRun[]): D1PreparedStatement[] {
  const rows = runs.map(({ workflow, ...run }) => ({
    ...run,
    workflowId: workflow.id,
    version: workflow.version,
    reply: nanoid(),
  }))
  return [
    `INSERT INTO runs (id, workflow_id, version, mode, source, expected, test_case_id, dedupe_key, pages, created_at)
     SELECT value ->> 'id', value ->> 'workflowId', value ->> 'version', value ->> 'mode', value ->> 'source',
       value ->> 'expected', value ->> 'testCaseId', value ->> 'key', value ->> 'pages', value ->> 'at' FROM json_each(?)`,
    `INSERT INTO run_files (run_id, file_id, position, document)
     SELECT r.value ->> 'id', p.value ->> 'id', p.key, p.value ->> 'document'
     FROM json_each(?) r, json_each(r.value, '$.papers') p`,
    `INSERT INTO deliveries (id, run_id, action_id, type, target, status, updated_at)
     SELECT value ->> 'reply', value ->> 'id', '${REPLY}', 'email', value ->> 'replyTo', 'pending', value ->> 'at'
     FROM json_each(?) WHERE value ->> 'replyTo' IS NOT NULL`,
  ].map((sql) => env.DB.prepare(sql).bind(JSON.stringify(rows)))
}

/** What the person at the website chose. A visitor can only test. */
export function wishesOf(form: FormData, visitor: boolean) {
  const mode = visitor
    ? "test"
    : choice(form.get("mode"), ["test", "live"], "mode")
  const expected = form.get("expected")
    ? choice(form.get("expected"), VERDICTS, "expected")
    : null
  return { mode, expected: mode === "test" ? expected : null }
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
