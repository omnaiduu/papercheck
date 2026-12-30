/** Makes runs from papers. Starting the work is up to the caller: `RunRunner.start`. */
import { and, eq, inArray, sql } from "drizzle-orm"
import { insertRows, listed, orm } from "./orm"
import { hasNoRule } from "../shared/chat-types"
import {
  deliveries,
  files as uploaded,
  run_files,
  runs,
  test_cases,
} from "./schema"
import { nanoid } from "nanoid"
import { z } from "zod"
import { dayIn } from "../shared/day"
import type {
  RunMode,
  RunSource,
  TestCase,
  Verdict,
  WorkflowDefinition,
} from "../shared/types"
import { sameText } from "../shared/values"
import { sha256 } from "./auth"
import {
  filesOfRun,
  getWorkflow,
  now,
  testFiles,
  type RunRow,
  type StoredWorkflow,
  type TestRow,
} from "./db"
import { choice, invalid, notLive, Refusal, VERDICTS } from "./errors"
import { reserveForGuest, type Counted } from "./limits"
import {
  checkPapers,
  dropPapers,
  hashSamples,
  papersOf,
  storePapers,
  type Paper,
  type StoredPaper,
  makePages,
} from "./papers"
import { PdfError } from "./pdf"
import { SAMPLES } from "./samples"
import { ownZone, releasePages, reservePages } from "./settings"

/** The delivery that answers the person who sent an email. Not an action id: those come from the workflow. */
export const REPLY = "@reply"

export interface NewRun {
  id?: string
  workflow: StoredWorkflow
  mode: RunMode
  source: RunSource
  expected?: Verdict | null
  testCaseId?: string
  /** When all tests were started together: they are counted as one round. */
  testRound?: string | null
  /** The same key gives the first run again. */
  dedupeKey?: string | null
  /** The guest who sends the papers. */
  by?: Counted | null
  /** Where the visitor's browser is. Without it the time zone of the owner counts. */
  timeZone?: string | null
  /** The approved sender who gets the result by email. */
  replyTo?: string
  /** The run whose action started this one, and the workflows before it in the chain. */
  startedBy?: string
  chain?: string[]
}

/** A key only finds runs of the same person. All visitors who send sample papers count as one: those runs are public. */
const dedupeHash = (
  { by, source, dedupeKey }: Omit<NewRun, "mode">,
  samples: boolean
) => {
  const who = samples ? "visitor" : by ? `${by.guest}:${source}` : source
  return dedupeKey ? sha256(`${who}:${dedupeKey}`) : null
}
const firstRun = async (env: Env, workflowId: string, key: string) =>
  (
    await orm(env)
      .select({ id: runs.id })
      .from(runs)
      .where(and(eq(runs.workflow_id, workflowId), eq(runs.dedupe_key, key)))
      .get()
  )?.id ?? null

/** Checks everything before anything is counted or stored. Gives the id of the run. */
export async function createRun(
  env: Env,
  papers: Paper[],
  { mode: wished, ...run }: NewRun
): Promise<string> {
  const { workflow, by } = run
  const def = workflow.definition
  if (hasNoRule(def)) throw invalid("There is no rule yet.")
  // Nothing that a guest sends may set off an action of the owner
  const trial = Boolean(by && !workflow.guest)
  const mode = trial ? "test" : wished
  const early = trial ? await checkPapers(def, papers) : null
  const samples = early && (await hashSamples(early))
  const key = await dedupeHash(run, samples !== null)
  const first = key && (await firstRun(env, workflow.id, key))
  if (first) return first
  const stranger = by && by.guest !== workflow.guest
  if ((mode === "live" || stranger) && workflow.status !== "live")
    throw notLive()
  const checked = early ?? (await checkPapers(def, papers))
  const timeZone = run.timeZone ?? (await ownZone(env))
  if (samples) {
    const today = dayIn(timeZone, now())
    const known = await sameReading(env, run, checked, samples, today)
    if (known) return known
    // Other visitors see this run, so it gets the names we know
    checked.forEach((p, i) => (p.name = SAMPLES.get(samples[i])!))
  }
  const guest = by && !samples ? by.guest : null
  await reservePages(env, checked.length, by)
  let stored: StoredPaper[] = []
  try {
    stored = await storePapers(env, checked)
    const id = run.id ?? nanoid()
    await store(env, [
      {
        ...run,
        mode,
        guest,
        id,
        key,
        papers: stored,
        pages: stored.length,
        at: now(),
        timeZone,
      },
    ])
    return id
  } catch (error) {
    await releasePages(env, checked.length, by)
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
const sameReading = async (
  env: Env,
  { workflow, expected }: Omit<NewRun, "mode">,
  papers: Paper[],
  hashes: string[],
  today: string
) => {
  const read = JSON.stringify(papers.map((p, i) => [hashes[i], p.document]))
  const row = await orm(env).get<{ id: string } | undefined>(
    sql`SELECT r.id FROM ${runs} r WHERE workflow_id = ${workflow.id} AND version = ${workflow.version} AND mode = 'test'
        AND status = 'done' AND review IS NULL AND guest IS NULL AND expected IS ${expected ?? null}
        AND created_at >= ${now().slice(0, 10)} AND today = ${today}
        AND ${read} = (SELECT json_group_array(json_array(sha256, document)) FROM
          (SELECT f.sha256, rf.document FROM ${run_files} rf JOIN ${uploaded} f ON f.id = rf.file_id WHERE rf.run_id = r.id ORDER BY rf.position))
      ORDER BY created_at DESC LIMIT 1`
  )
  return row?.id ?? null
}

/** With loops ruled out as well, one paper can never lead to more than a few runs. */
const MAX_CHAIN = 3

/** Runs the papers of a finished run through another workflow. Gives the same run again when it was made before. */
export async function followUp(
  env: Env,
  before: RunRow,
  workflowId: string
): Promise<string> {
  const source = "workflow"
  const key = await sha256(`${source}:${before.id}`)
  const first = await firstRun(env, workflowId, key)
  if (first) return first
  const chain = [...before.chain, before.workflow_id]
  if (chain.includes(workflowId))
    throw invalid(
      "That workflow has already checked these papers, and none runs twice in one chain."
    )
  if (chain.length >= MAX_CHAIN)
    throw invalid(`A chain of workflows stops after ${MAX_CHAIN} runs.`)
  const workflow = await getWorkflow(env, workflowId)
  if (workflow.guest !== before.workflow_guest)
    throw invalid("That workflow belongs to somebody else.")
  if (workflow.status !== "live") throw invalid("That workflow is not live.")

  const known = knownKinds(before, workflow.definition)
  const files = await filesOfRun(env, before.id)
  const pages = files.reduce((n, f) => n + (f.pages ?? 1), 0)
  const by = before.counted
  const timeZone = before.time_zone ?? (await ownZone(env))
  await reservePages(env, pages, by)
  const id = nanoid()
  try {
    await store(env, [
      {
        id,
        workflow,
        mode: "live",
        source,
        key,
        papers: files.map((f) => ({
          id: f.id,
          name: f.name,
          document:
            f.document !== null && known.has(f.document) ? f.document : null,
        })),
        pages,
        at: now(),
        by,
        timeZone,
        guest: before.guest,
        startedBy: before.id,
        chain,
      },
    ])
    return id
  } catch (error) {
    await releasePages(env, pages, by)
    throw error
  }
}

/**
 * Kinds that need no sorting again: the next workflow knows one kind, and the first one knew the same. The key alone
 * proves nothing, because many workflows call their paper "form". Any other paper may be of any kind.
 */
function knownKinds(before: RunRow, next: WorkflowDefinition): Set<string> {
  const [only, ...others] = next.documents
  const { documents } = before.definition
  const same = documents.some(
    (d) =>
      d.key === only.key &&
      sameText(d.label) === sameText(only.label) &&
      sameText(d.description) === sameText(only.description)
  )
  return new Set(same && !others.length ? [only.key] : [])
}

/** Keeps papers with the right answer. */
export async function createTest(
  env: Env,
  { id: workflowId, definition }: StoredWorkflow,
  form: FormData,
  by: Counted | null
): Promise<TestCase> {
  const name = form.get("name")
  if (typeof name !== "string" || !name.trim() || name.length > 200)
    throw invalid("Give the test a short name.")
  // "unsaid" for a paper of a conversation: there the person says in words what is right
  const expected =
    form.get("expected") === "unsaid"
      ? null
      : choice(form.get("expected"), VERDICTS, "expected")
  const papers = await checkPapers(definition, papersOf(form))
  if (by) await reserveForGuest(env, "tests", papers.length, by)
  const files = await storePapers(env, papers)
  // A paper that nobody marked is one of a conversation, which shows its pages at once and refuses what cannot be opened
  let pages: number | undefined
  if (expected === null || expected === "not_sure")
    try {
      pages = 0
      for (const [i, file] of files.entries())
        pages += await makePages(env, {
          ...file,
          mime: papers[i]!.mime,
          pages: null,
        })
    } catch (error) {
      await dropPapers(
        env,
        files.map((f) => f.id)
      )
      throw error instanceof PdfError ? invalid(error.message) : error
    }
  const test: TestCase = {
    id: nanoid(),
    name: name.trim(),
    expected,
    files,
    ...(pages !== undefined && { pages }),
    lastRun: null,
  }
  await orm(env)
    .insert(test_cases)
    .values({
      id: test.id,
      workflow_id: workflowId,
      name: test.name,
      expected: expected ?? "not_sure",
      unmarked: expected === null,
      files,
      created_at: now(),
    })
    .run()
  return test
}

/** Runs saved test papers with the current rule: all of them, or none when the daily limit is too low. */
export async function createTestRuns(
  env: Env,
  workflow: StoredWorkflow,
  tests: TestRow[],
  asRound: boolean,
  by: Counted | null,
  zone: string | null
): Promise<string[]> {
  if (hasNoRule(workflow.definition)) throw invalid("There is no rule yet.")
  const files = tests.map(testFiles)
  const results = await orm(env)
    .select({ id: uploaded.id, pages: uploaded.pages })
    .from(uploaded)
    .where(inArray(uploaded.id, listed(files.flat().map((f) => f.id))))
    .all()
  const pagesOf = new Map(results.map((f) => [f.id, f.pages ?? 1]))
  const pages = files.map((list) =>
    list.reduce((n, f) => n + (pagesOf.get(f.id) ?? 1), 0)
  )
  const total = pages.reduce((a, b) => a + b, 0)
  if (!total) return []
  const timeZone = zone ?? (await ownZone(env))
  await reservePages(env, total, by)

  const kinds = new Set(workflow.definition.documents.map((d) => d.key))
  const start = Date.now()
  const testRound = asRound ? new Date(start).toISOString() : null
  const runs = tests.map((test, i) => ({
    id: nanoid(),
    workflow,
    mode: "test" as const,
    source: "website" as const,
    expected: test.unmarked ? null : test.expected,
    testCaseId: test.id,
    testRound,
    by,
    timeZone,
    guest: by?.guest ?? null,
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
    await store(env, runs)
  } catch (error) {
    await releasePages(env, total, by)
    throw error
  }
  return runs.map((r) => r.id)
}

type ReadyRun = NewRun & {
  /** Whose run it is. Not set on a public run of sample papers. */
  guest: string | null
  id: string
  key?: string | null
  papers: StoredPaper[]
  pages: number
  at: string
  timeZone: string
}
/** When the answer of the database is lost on the way back, the runs may be there all the same. Then they count as stored. */
async function store(env: Env, ready: ReadyRun[]): Promise<void> {
  try {
    await insertRuns(env, ready)
  } catch (error) {
    const there = await orm(env)
      .select({ id: runs.id })
      .from(runs)
      .where(eq(runs.id, ready[0].id))
      .get()
    if (!there) throw error
  }
}
/** The same few statements for one run and for many: the free plan allows 50 queries in one request. */
function insertRuns(env: Env, ready: ReadyRun[]) {
  const runRows = insertRows(
    env,
    runs,
    ready.map(({ workflow, chain = [], by = null, ...run }) => ({
      id: run.id,
      workflow_id: workflow.id,
      version: workflow.version,
      mode: run.mode,
      source: run.source,
      expected: run.expected ?? null,
      test_case_id: run.testCaseId ?? null,
      test_round: run.testRound ?? null,
      dedupe_key: run.key ?? null,
      pages: run.pages,
      started_by: run.startedBy ?? null,
      chain,
      guest: run.guest,
      counted: by,
      created_at: run.at,
      // The day is fixed here, so a run that goes on after midnight or is tried again keeps it
      today: dayIn(run.timeZone, run.at),
      // A public run of sample papers stays, so it does not keep where the visitor was
      time_zone: by && !run.guest ? null : run.timeZone,
    }))
  )
  const fileRows = insertRows(
    env,
    run_files,
    ready.flatMap((run) =>
      run.papers.map((p, position) => ({
        run_id: run.id,
        file_id: p.id,
        position,
        document: p.document,
      }))
    )
  )
  const replies = ready.flatMap(({ id, replyTo, at }) =>
    replyTo
      ? {
          id: nanoid(),
          run_id: id,
          action_id: REPLY,
          type: "email" as const,
          target: replyTo,
          status: "pending" as const,
          updated_at: at,
        }
      : []
  )
  const db = orm(env)
  return replies.length
    ? db.batch([runRows, fileRows, insertRows(env, deliveries, replies)])
    : db.batch([runRows, fileRows])
}

/** What the person at the website chose. On a workflow of the owner a guest can only test. */
export function wishesOf(form: FormData, trial: boolean) {
  const mode = trial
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
