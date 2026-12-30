/** Rows of the database and the shapes the website gets from them. */
import {
  and,
  desc,
  eq,
  getTableColumns,
  inArray,
  isNotNull,
  lt,
  or,
  sql,
} from "drizzle-orm"
import { alias, type SQLiteColumn } from "drizzle-orm/sqlite-core"
import { z } from "zod"
import { NO_RULE } from "../shared/chat-types"
import { explain } from "../shared/explain"
import {
  Action as ActionShape,
  WorkflowDefinition as DefinitionShape,
} from "../shared/shape"
import type {
  Action,
  Delivery,
  Made,
  RunDetail,
  RunLink,
  RunMode,
  RunStatus,
  RunSummary,
  TestCase,
  Verdict,
  Workflow,
  WorkflowDefinition,
  WorkflowSummary,
} from "../shared/types"
import type { Viewer } from "./auth"
import { notFound } from "./errors"
import { GUEST_HOURS } from "./limits"
import { eachIn, isValue, listed, orm } from "./orm"
import { r, runListed, runShown, t, testShown } from "./samples"
import {
  deliveries,
  files,
  readable,
  readJson,
  run_files,
  run_steps,
  type RunResult as RunResultShape,
  runs,
  test_cases,
  TestFiles,
  workflow_versions,
  workflows,
} from "./schema"

export const now = () => new Date().toISOString()
/** A new status does not compile until it is decided here whether a run is over then. */
const ENDED: Record<RunStatus, boolean> = {
  queued: false,
  running: false,
  done: true,
  failed: true,
}
export const hasEnded = (status: RunStatus) => ENDED[status]
/** The same as a condition, for a run `r`. */
export const HAS_ENDED = inArray(
  r.status,
  Object.entries(ENDED).flatMap(([s, over]) => (over ? [s as RunStatus] : []))
)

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
type Listed = Pick<WorkflowDefinition, "name" | "sentence" | "actions">
function withoutNames({ sentence, actions }: Listed): string {
  const names = actions.flatMap((a) =>
    a.type === "workflow" && a.name ? [wholePhrase(a.name)] : []
  )
  return names.reduce((text, name) => text.replace(name, HIDDEN), sentence)
}
function forVisitor<T extends Listed>(def: T): T {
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
const seenBy = <T extends Listed>(all: boolean, def: T): T =>
  all ? def : forVisitor(def)

// ---------------------------------------------------------------- workflows
export type StoredWorkflow = typeof workflows.$inferSelect

export const findWorkflow = async (
  env: Env,
  id: string
): Promise<StoredWorkflow | null> =>
  (await orm(env).select().from(workflows).where(eq(workflows.id, id)).get()) ??
  null
export const findWorkflowByToken = async (
  env: Env,
  token: string
): Promise<StoredWorkflow | null> =>
  (await orm(env)
    .select()
    .from(workflows)
    .where(eq(workflows.email_token, token))
    .get()) ?? null
export async function getWorkflow(
  env: Env,
  id: string
): Promise<StoredWorkflow> {
  const workflow = await findWorkflow(env, id)
  if (!workflow) throw notFound("workflow")
  return workflow
}

/** For a visitor a workflow of the owner that is not public does not exist. */
function shownTo<T extends Pick<StoredWorkflow, "guest" | "public">>(
  viewer: Viewer,
  workflow: T
): T {
  if (!viewer.owner && !workflow.guest && !workflow.public)
    throw notFound("workflow")
  return workflow
}
export const visibleWorkflow = async (env: Env, viewer: Viewer, id: string) =>
  shownTo(viewer, await getWorkflow(env, id))
/** Who it belongs to, without reading its rule: a workflow whose rule is broken can still be deleted. */
export async function workflowOwner(env: Env, viewer: Viewer, id: string) {
  const found = await orm(env)
    .select({
      id: workflows.id,
      guest: workflows.guest,
      public: workflows.public,
    })
    .from(workflows)
    .where(eq(workflows.id, id))
    .get()
  if (!found) throw notFound("workflow")
  return shownTo(viewer, found)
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
    public: w.public,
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

/** The column as it is stored, to be read row by row. */
const asText = (column: SQLiteColumn) => sql<string>`${column}`
const Seen = z.record(z.string(), z.unknown())
/** As it stands in the stored definition of a conversation that has no rule yet. */
const NO_RULE_TEXT = `"sentence":${JSON.stringify(NO_RULE.sentence)}`
const ListedShape = DefinitionShape.pick({
  name: true,
  sentence: true,
  actions: true,
})
/** The owner's first, then those of visitors. */
export async function listWorkflows(
  env: Env,
  viewer: Viewer
): Promise<WorkflowSummary[]> {
  const w = alias(workflows, "w")
  const mine = or(
    runListed(viewer),
    viewer.owner ? isNotNull(w.guest) : undefined
  )
  const rows = await orm(env)
    .select({
      ...getTableColumns(w),
      definition: asText(w.definition),
      total: sql<number>`count(${r.id})`,
      pass: sql<number>`total(${r.status} = 'done' AND ${r.verdict} = 'pass')`,
      problem: sql<number>`total(${r.status} = 'done' AND ${r.verdict} = 'problem')`,
      not_sure: sql<number>`total(${r.status} = 'done' AND ${r.verdict} = 'not_sure')`,
      failed: sql<number>`total(${r.status} = 'failed')`,
    })
    .from(w)
    .leftJoin(
      r,
      and(eq(r.workflow_id, w.id), eq(r.mode, "live"), HAS_ENDED, mine)
    )
    .where(
      viewer.owner ? undefined : or(eq(w.public, true), isNotNull(w.guest))
    )
    .groupBy(w.id)
    .orderBy(isNotNull(w.guest), desc(w.updated_at))
    .all()
  // A conversation that has no rule yet is not shown as a workflow
  const made = rows.filter(
    (w) => w.status !== "draft" || !w.definition.includes(NO_RULE_TEXT)
  )
  return readable(made, (w) => {
    const def = readJson(ListedShape, w.definition, "workflows.definition")
    const { name, sentence } = seenBy(mayEdit(viewer, w.guest), def)
    const { total, pass, problem, not_sure, failed } = w
    return {
      ...madeOf(viewer, w),
      id: w.id,
      public: w.public,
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
export async function workflowNames(env: Env, guest: string | null) {
  const rows = await orm(env)
    .select({ id: workflows.id, named: named(workflows.definition) })
    .from(workflows)
    .where(
      and(
        isValue(workflows.guest, guest),
        sql`instr(${workflows.definition}, ${NO_RULE_TEXT}) = 0`
      )
    )
    .orderBy(desc(workflows.updated_at))
    .all()
  return readable(rows, ({ id, named }) => ({ id, name: readNamed(named)[0] }))
}
/** The name and the actions of a definition, or null when it is not JSON. */
const named = (definition: SQLiteColumn) =>
  sql<
    string | null
  >`CASE WHEN json_valid(${definition}) THEN json_extract(${definition}, '$.name', '$.actions') END`
const Named = z.tuple([z.string(), z.array(ActionShape)])
const readNamed = (json: string | null) =>
  readJson(Named, json ?? "", "definition")

// ---------------------------------------------------------------- runs
/** What a run found, stored as one JSON text. */
export type RunResult = z.infer<typeof RunResultShape>
/** Older runs did not store it: they used the UTC day. */
export const todayOf = (r: { today: string | null; created_at: string }) =>
  r.today ?? r.created_at.slice(0, 10)
const v = alias(workflow_versions, "v")
const w = alias(workflows, "w")
const summaryColumns = {
  id: r.id,
  workflow_id: r.workflow_id,
  guest: r.guest,
  /** Who made the workflow. `guest` is who sent the papers. */
  workflow_guest: w.guest,
  named: named(v.definition),
  version: r.version,
  mode: r.mode,
  source: r.source,
  status: r.status,
  verdict: r.verdict,
  reason: r.reason,
  expected: r.expected,
  test_case_id: r.test_case_id,
  needs_review: r.needs_review,
  created_at: r.created_at,
  duration_ms: r.duration_ms,
}
/** The rule is the one that the run was checked with. */
const itsVersion = and(
  eq(v.workflow_id, r.workflow_id),
  eq(v.version, r.version)
)
const summaryRows = (env: Env) =>
  orm(env)
    .select(summaryColumns)
    .from(r)
    .innerJoin(v, itsVersion)
    .innerJoin(w, eq(w.id, r.workflow_id))
type SummaryRow = Awaited<
  ReturnType<ReturnType<typeof summaryRows>["all"]>
>[number]

function summary(viewer: Viewer, row: SummaryRow): RunSummary {
  const [name, actions] = readNamed(row.named)
  return masked(
    mayEdit(viewer, row.workflow_guest),
    plainSummary(viewer, row, name),
    actions
  )
}
const plainSummary = (
  viewer: Viewer,
  r: Omit<SummaryRow, "named">,
  workflowName: string
): RunSummary => ({
  ...madeOf(viewer, r),
  id: r.id,
  workflowId: r.workflow_id,
  workflowName,
  version: r.version,
  mode: r.mode,
  source: r.source,
  status: r.status,
  verdict: r.verdict,
  reason: r.reason,
  expected: r.expected,
  needsReview: r.needs_review,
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
  const rows = await summaryRows(env)
    .where(
      and(
        runListed(viewer, f.guests),
        // The plus keeps SQLite from going through all runs of the workflow for the few that wait
        f.workflowId
          ? f.review
            ? sql`+${r.workflow_id} = ${f.workflowId}`
            : eq(r.workflow_id, f.workflowId)
          : undefined,
        f.mode ? eq(r.mode, f.mode) : undefined,
        f.verdict ? eq(r.verdict, f.verdict) : undefined,
        // Written out: with a bound value the index of these runs is not used
        f.review ? sql`${r.needs_review} = 1` : undefined,
        f.before ? lt(r.created_at, f.before) : undefined
      )
    )
    .orderBy(desc(r.created_at), r.id)
    .limit(50)
    .all()
  return readable(rows, (row) => summary(viewer, row))
}

/** In the order of the ids. */
export async function summaries(
  env: Env,
  viewer: Viewer,
  ids: string[]
): Promise<RunSummary[]> {
  const rows = await summaryRows(env)
    .where(inArray(r.id, listed(ids)))
    .all()
  const found = new Map(
    readable(rows, (row) => [row.id, summary(viewer, row)] as const)
  )
  return ids.flatMap((id) => found.get(id) ?? [])
}

const runRow = (env: Env, id: string) =>
  orm(env)
    .select({
      ...getTableColumns(r),
      workflow_guest: w.guest,
      definition: v.definition,
    })
    .from(r)
    .innerJoin(v, itsVersion)
    .innerJoin(w, eq(w.id, r.workflow_id))
    .where(eq(r.id, id))
    .get()
export type RunRow = NonNullable<Awaited<ReturnType<typeof runRow>>>
export const findRun = async (env: Env, id: string): Promise<RunRow | null> =>
  (await runRow(env, id)) ?? null
export async function getRun(env: Env, id: string): Promise<RunRow> {
  const run = await findRun(env, id)
  if (!run) throw notFound("run")
  return run
}
export const resultOf = (run: Pick<RunRow, "result">): RunResult =>
  run.result ?? { readings: null, matches: [], answers: [], evaluation: null }

const fileRows = (env: Env, runId: string) =>
  orm(env)
    .select({
      id: files.id,
      name: files.name,
      mime: files.mime,
      pages: files.pages,
      document: run_files.document,
    })
    .from(run_files)
    .innerJoin(files, eq(files.id, run_files.file_id))
    .where(eq(run_files.run_id, runId))
    .orderBy(run_files.position)
    .all()
export type RunFileRow = Awaited<ReturnType<typeof fileRows>>[number]
export const filesOfRun = (env: Env, runId: string): Promise<RunFileRow[]> =>
  fileRows(env, runId)

export type DeliveryRow = typeof deliveries.$inferSelect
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
export const runAccess = async (env: Env, viewer: Viewer, id: string) =>
  (await orm(env)
    .select({
      shown: runShown(viewer),
      guest: r.guest,
      workflow_id: r.workflow_id,
    })
    .from(r)
    .where(eq(r.id, id))
    .get()) ?? null
/** A page is shown with a run or a test that is shown. */
export const fileShown = async (env: Env, viewer: Viewer, id: string) =>
  Boolean(
    await orm(env).get(
      sql`SELECT 1 FROM ${run_files} JOIN ${runs} r ON ${r.id} = ${run_files.run_id}
            WHERE ${run_files.file_id} = ${id} AND ${runShown(viewer)}
          UNION ALL SELECT 1 FROM ${test_cases} t, ${eachIn(t.files)} f
            WHERE f.value ->> 'id' = ${id} AND ${testShown(viewer)} LIMIT 1`
    )
  )

/** The runs before and after this one, as far as this person may see them. */
async function linksOf(env: Env, viewer: Viewer, run: RunRow) {
  const rows = await orm(env)
    .select({
      id: r.id,
      workflowId: r.workflow_id,
      named: named(v.definition),
    })
    .from(r)
    .innerJoin(v, itsVersion)
    .where(
      and(
        or(
          run.started_by ? eq(r.id, run.started_by) : undefined,
          eq(r.started_by, run.id)
        ),
        runShown(viewer)
      )
    )
    .orderBy(r.created_at)
    .all()
  const results = readable(rows, ({ named, ...link }): RunLink => ({
    ...link,
    workflowName: readNamed(named)[0],
  }))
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
  const [papers, steps, sent, links] = await Promise.all([
    filesOfRun(env, id),
    orm(env)
      .select({
        seq: run_steps.seq,
        kind: run_steps.kind,
        title: run_steps.title,
        status: run_steps.status,
        ms: run_steps.ms,
        detail: run_steps.detail,
      })
      .from(run_steps)
      .where(eq(run_steps.run_id, id))
      .orderBy(run_steps.seq)
      .all(),
    orm(env)
      .select()
      .from(deliveries)
      .where(eq(deliveries.run_id, id))
      .orderBy(sql`rowid`)
      .all(),
    linksOf(env, viewer, run),
  ])
  const all = mayEdit(viewer, run.workflow_guest)
  const definition = seenBy(all, run.definition)
  const detail = {
    ...plainSummary(viewer, run, run.definition.name),
    definition,
    today: todayOf(run),
    files: papers.map(({ pages, ...f }) => ({
      ...f,
      pages: Array.from({ length: pages ?? 0 }, (_, i) => ({
        url: `/api/files/${f.id}/${i + 1}`,
        page: i + 1,
      })),
    })),
    steps,
    ...resultOf(run),
    deliveries: sent.map((d) => deliveryFor(all, d)),
    review: run.review,
    error: run.error,
    explanation: run.explanation,
  }
  return { ...masked(all, detail, run.definition.actions), ...links }
}

// ---------------------------------------------------------------- test cases
export type TestRow = typeof test_cases.$inferSelect & { pages?: number | null }
export const testFiles = (t: TestRow): TestCase["files"] => t.files
export async function getTest(env: Env, id: string): Promise<TestRow> {
  const test = await orm(env)
    .select()
    .from(test_cases)
    .where(eq(test_cases.id, id))
    .get()
  if (!test) throw notFound("test")
  return test
}
export async function testRows(
  env: Env,
  viewer: Viewer,
  workflowId: string
): Promise<TestRow[]> {
  const rows = await orm(env)
    .select({
      ...getTableColumns(t),
      files: asText(t.files),
      seen: asText(t.seen),
      pages: sql<
        number | null
      >`(SELECT sum(p.pages) FROM json_each(CASE WHEN json_valid(${t.files}) THEN ${t.files} ELSE '[]' END) x
        JOIN ${files} p ON p.id = x.value ->> 'id')`,
    })
    .from(t)
    .where(and(eq(t.workflow_id, workflowId), testShown(viewer)))
    .orderBy(t.created_at, sql`rowid`)
    .all()
  return readable(rows, (row) => ({
    ...row,
    files: readJson(TestFiles, row.files, "test_cases.files"),
    seen: readJson(Seen, row.seen, "test_cases.seen"),
  }))
}

export async function listTests(
  env: Env,
  viewer: Viewer,
  workflowId: string
): Promise<TestCase[]> {
  const [tests, lastRuns] = await Promise.all([
    testRows(env, viewer, workflowId),
    summaryRows(env)
      .innerJoin(t, eq(t.id, r.test_case_id))
      .where(
        and(
          eq(t.workflow_id, workflowId),
          sql`${r.id} = (SELECT ${r.id} FROM ${runs} r WHERE ${r.test_case_id} = ${t.id} AND ${runShown(viewer)}
            ORDER BY ${r.created_at} DESC LIMIT 1)`
        )
      )
      .all(),
  ])
  const last = new Map(
    readable(
      lastRuns,
      (row) => [row.test_case_id, summary(viewer, row)] as const
    )
  )
  return tests.map((t) => ({
    id: t.id,
    name: t.name,
    expected: t.unmarked ? null : t.expected,
    files: testFiles(t),
    // Not there when the pages are not made yet
    ...(t.pages !== null && { pages: t.pages }),
    lastRun: last.get(t.id) ?? null,
  }))
}
