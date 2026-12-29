/** Rows of the database and the shapes the website gets from them. */
import { explain } from "../../shared/explain"
import type {
  Action,
  Counts,
  Delivery,
  Evaluation,
  Explanation,
  Made,
  Readings,
  Review,
  RunDetail,
  RunLink,
  RunMode,
  RunSource,
  RunStatus,
  RunStep,
  RunSummary,
  TestCase,
  Verdict,
  Workflow,
  WorkflowDefinition,
  WorkflowStatus,
  WorkflowSummary,
} from "../../shared/types"
import type { Viewer } from "./auth"
import { notFound } from "./errors"
import { GUEST_HOURS } from "./limits"
import { runListed, runShown, testShown } from "./samples"

export const now = () => new Date().toISOString()
export const HAS_ENDED = "status IN ('done', 'failed')"
export const hasEnded = (status: RunStatus) =>
  status === "done" || status === "failed"

/** Only the maker and the owner may change a thing. `guest` is the hash of the maker, null for the owner. */
export const mayEdit = (viewer: Viewer, guest: string | null) =>
  viewer.owner || (guest !== null && guest === viewer.guest)
const madeOf = (
  viewer: Viewer,
  { guest, created_at }: { guest: string | null; created_at: string }
): Made => ({
  madeBy: guest ? "visitor" : "owner",
  canEdit: mayEdit(viewer, guest),
  expiresAt: guest
    ? new Date(Date.parse(created_at) + GUEST_HOURS * 3_600_000).toISOString()
    : null,
})

// ---------------------------------------------------------------- what visitors may see
const HIDDEN = "(hidden)"
const literal = (text: string) => text.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")
/** For finding an address in a text, however its start and end are written. */
export const addressPattern = (address: string) =>
  literal(address.replace(/^https:\/\/|\/+$/gi, ""))
/** For finding a name in a text: not inside a longer word, and with any spaces and capitals. */
export const wholePhrase = (name: string) =>
  new RegExp(
    `(?<![\\p{L}\\p{N}])${name.trim().split(/\s+/).map(literal).join("\\s+")}(?![\\p{L}\\p{N}])`,
    "giu"
  )
/** Nobody but who may edit a workflow learns where results are sent, also when a rule or a reason names the address. */
export function masked<T>(all: boolean, value: T, actions: Action[]): T {
  if (all || !actions.length) return value
  const targets = actions.map((a) =>
    addressPattern(JSON.stringify(a.target).slice(1, -1))
  )
  const any = new RegExp(`(?:https://)?(?:${targets.join("|")})`, "gi")
  return JSON.parse(JSON.stringify(value).replace(any, HIDDEN)) as T
}
/** The person may have written the name of the workflow that comes next. */
function withoutNames({ sentence, actions }: WorkflowDefinition): string {
  const names = actions.flatMap((a) =>
    a.type === "workflow" && a.name ? [wholePhrase(a.name)] : []
  )
  return names.reduce((text, name) => text.replace(name, HIDDEN), sentence)
}
function forVisitor(def: WorkflowDefinition): WorkflowDefinition {
  const actions = def.actions.map(({ id, when, type, target }) => ({
    id,
    when,
    type,
    target,
  }))
  return masked(
    false,
    { ...def, sentence: withoutNames(def), actions },
    actions
  )
}
const seenBy = (all: boolean, json: string) => {
  const def = JSON.parse(json) as WorkflowDefinition
  return all ? def : forVisitor(def)
}

// ---------------------------------------------------------------- workflows
interface WorkflowRow {
  id: string
  public: number
  status: WorkflowStatus
  version: number
  definition: string
  email_token: string
  api_key_hash: string | null
  /** The guest who made it, null for the owner. */
  guest: string | null
  created_at: string
  updated_at: string
}
export interface StoredWorkflow extends Omit<WorkflowRow, "definition"> {
  definition: WorkflowDefinition
}
const opened = (row: WorkflowRow | null): StoredWorkflow | null =>
  row && {
    ...row,
    definition: JSON.parse(row.definition) as WorkflowDefinition,
  }

export const findWorkflow = async (env: Env, id: string) =>
  opened(
    await env.DB.prepare("SELECT * FROM workflows WHERE id = ?")
      .bind(id)
      .first<WorkflowRow>()
  )
export const findWorkflowByToken = async (env: Env, token: string) =>
  opened(
    await env.DB.prepare("SELECT * FROM workflows WHERE email_token = ?")
      .bind(token)
      .first<WorkflowRow>()
  )
export async function getWorkflow(
  env: Env,
  id: string
): Promise<StoredWorkflow> {
  const workflow = await findWorkflow(env, id)
  if (!workflow) throw notFound("workflow")
  return workflow
}

/** For a visitor a workflow of the owner that is not public does not exist. */
export async function visibleWorkflow(env: Env, viewer: Viewer, id: string) {
  const workflow = await getWorkflow(env, id)
  if (!viewer.owner && !workflow.guest && !workflow.public)
    throw notFound("workflow")
  return workflow
}

export function workflowFor(
  env: Env,
  viewer: Viewer,
  w: StoredWorkflow,
  /** The end of this visitor's own address, if they asked for one. */
  token: string | null
): Workflow {
  const definition = mayEdit(viewer, w.guest)
    ? w.definition
    : forVisitor(w.definition)
  const address = viewer.owner ? (w.guest ? null : w.email_token) : token
  return {
    ...madeOf(viewer, w),
    id: w.id,
    public: w.public === 1,
    status: w.status,
    version: w.version,
    definition,
    explanation: explain(definition),
    emailAddress:
      address && env.EMAIL_DOMAIN
        ? `check+${address}@${env.EMAIL_DOMAIN}`
        : null,
    emailOn: Boolean(env.EMAIL_DOMAIN),
    createdAt: w.created_at,
    updatedAt: w.updated_at,
  }
}

/** The owner's first, then those of visitors. */
export async function listWorkflows(
  env: Env,
  viewer: Viewer
): Promise<WorkflowSummary[]> {
  const { results } = await env.DB.prepare(
    `SELECT w.id, w.public, w.status, w.version, w.definition, w.guest, w.created_at, w.updated_at, count(r.id) AS total,
       total(r.status = 'done' AND r.verdict = 'pass') AS pass,
       total(r.status = 'done' AND r.verdict = 'problem') AS problem,
       total(r.status = 'done' AND r.verdict = 'not_sure') AS not_sure,
       total(r.status = 'failed') AS failed
     FROM workflows w LEFT JOIN runs r ON r.workflow_id = w.id AND r.mode = 'live' AND r.${HAS_ENDED} AND (${runListed(viewer)} OR (${Number(viewer.owner)} AND w.guest IS NOT NULL))
     ${viewer.owner ? "" : "WHERE w.public = 1 OR w.guest IS NOT NULL"} GROUP BY w.id ORDER BY w.guest IS NOT NULL, w.updated_at DESC`
  ).all<WorkflowRow & Counts>()
  return results.map((w) => {
    const { name, sentence } = seenBy(mayEdit(viewer, w.guest), w.definition)
    const { total, pass, problem, not_sure, failed } = w
    return {
      ...madeOf(viewer, w),
      id: w.id,
      public: w.public === 1,
      name,
      sentence,
      status: w.status,
      version: w.version,
      updatedAt: w.updated_at,
      counts: { total, pass, problem, not_sure, failed },
    }
  })
}

/** For choosing the workflow that comes next: only those of the same maker. The one changed last comes first. */
export const workflowNames = async (env: Env, guest: string | null) =>
  (
    await env.DB.prepare(
      "SELECT id, json_extract(definition, '$.name') AS name FROM workflows WHERE guest IS ? ORDER BY updated_at DESC"
    )
      .bind(guest)
      .all<{ id: string; name: string }>()
  ).results

// ---------------------------------------------------------------- runs
/** What a run found, stored as one JSON text. */
export interface RunResult {
  readings: Readings | null
  matches: RunDetail["matches"]
  answers: RunDetail["answers"]
  evaluation: Evaluation | null
}
interface SummaryRow {
  id: string
  workflow_id: string
  workflow_name: string
  /** Who made the workflow, and who sent the papers. */
  workflow_guest: string | null
  guest: string | null
  /** JSON, for hiding the addresses. */
  actions: string
  version: number
  mode: RunMode
  source: RunSource
  status: RunStatus
  verdict: Verdict | null
  reason: string | null
  expected: Verdict | null
  test_case_id: string | null
  needs_review: number
  created_at: string
  duration_ms: number | null
}
export interface RunRow extends SummaryRow {
  definition: string
  result: string | null
  review: string | null
  explanation: string | null
  error: string | null
  finished_at: string | null
  pages: number
  /** JSON of `Counted`: the guest whose limits it counts in. */
  counted: string | null
  /** The run whose action started this one. */
  started_by: string | null
  /** JSON list of the workflows that ran before this one in the chain. */
  chain: string
  /** The day that the rule took for "today", and where that was. */
  today: string | null
  time_zone: string | null
}
/** Older runs did not store it: they used the UTC day. */
export const todayOf = (r: Pick<RunRow, "today" | "created_at">) =>
  r.today ?? r.created_at.slice(0, 10)
const MAKER =
  "(SELECT guest FROM workflows WHERE id = r.workflow_id) AS workflow_guest"
const SUMMARY = `SELECT r.id, r.workflow_id, r.guest, ${MAKER}, json_extract(v.definition, '$.name') AS workflow_name,
  json_extract(v.definition, '$.actions') AS actions, r.version, r.mode,
  r.source, r.status, r.verdict, r.reason, r.expected, r.test_case_id, r.needs_review, r.created_at, r.duration_ms
  FROM runs r JOIN workflow_versions v ON v.workflow_id = r.workflow_id AND v.version = r.version`

const actionsOf = (r: SummaryRow) => JSON.parse(r.actions) as Action[]
const summary = (viewer: Viewer, r: SummaryRow): RunSummary =>
  masked(
    mayEdit(viewer, r.workflow_guest),
    plainSummary(viewer, r),
    actionsOf(r)
  )
const plainSummary = (viewer: Viewer, r: SummaryRow): RunSummary => ({
  ...madeOf(viewer, r),
  id: r.id,
  workflowId: r.workflow_id,
  workflowName: r.workflow_name,
  version: r.version,
  mode: r.mode,
  source: r.source,
  status: r.status,
  verdict: r.verdict,
  reason: r.reason,
  expected: r.expected,
  needsReview: r.needs_review === 1,
  createdAt: r.created_at,
  durationMs: r.duration_ms,
})

export interface RunFilter {
  workflowId?: string
  mode?: RunMode
  verdict?: Verdict
  review?: boolean
  before?: string
  /** Only for the owner: the runs of guests instead, or everybody's. */
  guests?: boolean | "all"
}
export async function listRuns(
  env: Env,
  viewer: Viewer,
  f: RunFilter
): Promise<RunSummary[]> {
  const parts: [string, unknown][] = []
  // The plus keeps SQLite from going through all runs of the workflow for the few that wait
  if (f.workflowId)
    parts.push([`${f.review ? "+" : ""}r.workflow_id = ?`, f.workflowId])
  if (f.mode) parts.push(["r.mode = ?", f.mode])
  if (f.verdict) parts.push(["r.verdict = ?", f.verdict])
  if (f.before) parts.push(["r.created_at < ?", f.before])
  const where = [
    runListed(viewer, f.guests),
    // Written out: with a bound value the index of these runs is not used
    ...(f.review ? ["r.needs_review = 1"] : []),
    ...parts.map(([sql]) => sql),
  ].join(" AND ")
  const { results } = await env.DB.prepare(
    `${SUMMARY} WHERE ${where} ORDER BY r.created_at DESC, r.id LIMIT 50`
  )
    .bind(...parts.map(([, value]) => value))
    .all<SummaryRow>()
  return results.map((r) => summary(viewer, r))
}

/** In the order of the ids. */
export async function summaries(
  env: Env,
  viewer: Viewer,
  ids: string[]
): Promise<RunSummary[]> {
  const { results } = await env.DB.prepare(
    `${SUMMARY} WHERE r.id IN (SELECT value FROM json_each(?))`
  )
    .bind(JSON.stringify(ids))
    .all<SummaryRow>()
  const found = new Map(results.map((r) => [r.id, summary(viewer, r)]))
  return ids.flatMap((id) => found.get(id) ?? [])
}

export const findRun = (env: Env, id: string) =>
  env.DB.prepare(
    `SELECT r.*, ${MAKER}, v.definition, json_extract(v.definition, '$.name') AS workflow_name,
       json_extract(v.definition, '$.actions') AS actions
     FROM runs r JOIN workflow_versions v ON v.workflow_id = r.workflow_id AND v.version = r.version WHERE r.id = ?`
  )
    .bind(id)
    .first<RunRow>()
export async function getRun(env: Env, id: string): Promise<RunRow> {
  const run = await findRun(env, id)
  if (!run) throw notFound("run")
  return run
}
export const resultOf = (run: Pick<RunRow, "result">): RunResult =>
  run.result
    ? (JSON.parse(run.result) as RunResult)
    : { readings: null, matches: [], answers: [], evaluation: null }

export interface RunFileRow {
  id: string
  name: string
  mime: string
  document: string | null
  pages: number | null
}
export const filesOfRun = async (env: Env, runId: string) =>
  (
    await env.DB.prepare(
      `SELECT f.id, f.name, f.mime, f.pages, rf.document FROM run_files rf JOIN files f ON f.id = rf.file_id
       WHERE rf.run_id = ? ORDER BY rf.position`
    )
      .bind(runId)
      .all<RunFileRow>()
  ).results

export interface DeliveryRow {
  id: string
  run_id: string
  action_id: string
  type: Delivery["type"]
  target: string
  status: Delivery["status"]
  attempts: number
  response: string | null
  reply: string | null
  updated_at: string
}
export const deliveryFor = (all: boolean, d: DeliveryRow): Delivery => ({
  id: d.id,
  type: d.type,
  target: all ? d.target : HIDDEN,
  status: d.status,
  attempts: d.attempts,
  response: all ? d.response : null,
  reply: all ? d.reply : null,
  updatedAt: d.updated_at,
})

/** What decides whether this person may see a run and change it. */
export const runAccess = (env: Env, viewer: Viewer, id: string) =>
  env.DB.prepare(
    `SELECT ${runShown(viewer)} AS shown, r.guest, r.workflow_id FROM runs r WHERE r.id = ?`
  )
    .bind(id)
    .first<{ shown: number; guest: string | null; workflow_id: string }>()
/** A page is shown with a run or a test that is shown. */
export const fileShown = async (env: Env, viewer: Viewer, id: string) =>
  Boolean(
    await env.DB.prepare(
      `SELECT 1 FROM run_files rf JOIN runs r ON r.id = rf.run_id WHERE rf.file_id = ?1 AND ${runShown(viewer)}
       UNION ALL SELECT 1 FROM test_cases t, json_each(t.files) f WHERE f.value ->> 'id' = ?1 AND ${testShown(viewer)} LIMIT 1`
    )
      .bind(id)
      .first()
  )

/** The runs before and after this one, as far as this person may see them. */
async function linksOf(env: Env, viewer: Viewer, run: RunRow) {
  const { results } = await env.DB.prepare(
    `SELECT r.id, r.workflow_id AS workflowId, json_extract(v.definition, '$.name') AS workflowName
     FROM runs r JOIN workflow_versions v ON v.workflow_id = r.workflow_id AND v.version = r.version
     WHERE (r.id = ?1 OR r.started_by = ?2) AND ${runShown(viewer)} ORDER BY r.created_at`
  )
    .bind(run.started_by, run.id)
    .all<RunLink>()
  return {
    startedBy: results.find((r) => r.id === run.started_by) ?? null,
    started: results.filter((r) => r.id !== run.started_by),
  }
}

export async function runDetail(
  env: Env,
  viewer: Viewer,
  id: string
): Promise<RunDetail> {
  const run = await getRun(env, id)
  const [files, steps, deliveries, links] = await Promise.all([
    filesOfRun(env, id),
    env.DB.prepare(
      "SELECT seq, kind, title, status, ms, detail FROM run_steps WHERE run_id = ? ORDER BY seq"
    )
      .bind(id)
      .all<RunStep>(),
    env.DB.prepare("SELECT * FROM deliveries WHERE run_id = ? ORDER BY rowid")
      .bind(id)
      .all<DeliveryRow>(),
    linksOf(env, viewer, run),
  ])
  const all = mayEdit(viewer, run.workflow_guest)
  const definition = seenBy(all, run.definition)
  const detail = {
    ...plainSummary(viewer, run),
    definition,
    today: todayOf(run),
    files: files.map(({ pages, ...f }) => ({
      ...f,
      pages: Array.from({ length: pages ?? 0 }, (_, i) => ({
        url: `/api/files/${f.id}/${i + 1}`,
        page: i + 1,
      })),
    })),
    steps: steps.results,
    ...resultOf(run),
    deliveries: deliveries.results.map((d) => deliveryFor(all, d)),
    review: run.review ? (JSON.parse(run.review) as Review) : null,
    error: run.error,
    explanation: run.explanation
      ? (JSON.parse(run.explanation) as Explanation)
      : null,
  }
  return { ...masked(all, detail, actionsOf(run)), ...links }
}

// ---------------------------------------------------------------- test cases
export interface TestRow {
  id: string
  workflow_id: string
  name: string
  expected: Verdict
  files: string
}
export const testFiles = (t: TestRow) =>
  JSON.parse(t.files) as TestCase["files"]
export async function getTest(env: Env, id: string): Promise<TestRow> {
  const test = await env.DB.prepare("SELECT * FROM test_cases WHERE id = ?")
    .bind(id)
    .first<TestRow>()
  if (!test) throw notFound("test")
  return test
}
export const testRows = async (env: Env, viewer: Viewer, workflowId: string) =>
  (
    await env.DB.prepare(
      `SELECT * FROM test_cases t WHERE workflow_id = ? AND ${testShown(viewer)} ORDER BY created_at, rowid`
    )
      .bind(workflowId)
      .all<TestRow>()
  ).results

export async function listTests(
  env: Env,
  viewer: Viewer,
  workflowId: string
): Promise<TestCase[]> {
  const [tests, runs] = await Promise.all([
    testRows(env, viewer, workflowId),
    env.DB.prepare(
      `${SUMMARY} JOIN test_cases t ON t.id = r.test_case_id
       WHERE t.workflow_id = ? AND r.id = (SELECT r.id FROM runs r WHERE r.test_case_id = t.id AND ${runShown(viewer)} ORDER BY r.created_at DESC LIMIT 1)`
    )
      .bind(workflowId)
      .all<SummaryRow>(),
  ])
  const last = new Map(
    runs.results.map((r) => [r.test_case_id, summary(viewer, r)])
  )
  return tests.map((t) => ({
    id: t.id,
    name: t.name,
    expected: t.expected,
    files: testFiles(t),
    lastRun: last.get(t.id) ?? null,
  }))
}
