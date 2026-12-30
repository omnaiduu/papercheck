/**
 * The tables, as migrations/*.sql made them. To change one: edit it here, run `npm run db:generate`, read the new SQL file.
 * Names are those of the database, so a wrong one does not compile.
 */
import { sql } from "drizzle-orm"
import {
  customType,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  unique,
  uniqueIndex,
  type AnySQLiteColumn,
} from "drizzle-orm/sqlite-core"
import { z } from "zod"
import {
  ActionType,
  AskAnswer,
  Evaluation,
  Explanation,
  MatchSet,
  Readings,
  Review,
  ScalarField,
  Verdict,
  WorkflowDefinition,
} from "../shared/shape"

// ---------------------------------------------------------------- JSON kept as text
/** Says where, but not what was there: that may come from somebody's papers, and errors are logged. */
export class StoredError extends Error {
  constructor(what: string, why: string) {
    super(`stored ${what} does not fit: ${why}`)
    this.name = "StoredError"
  }
}
/** The stored value as it is, once it is known to fit. */
export function readJson<S extends z.ZodType>(
  shape: S,
  json: string,
  what: string
): z.output<S> {
  let value: unknown
  try {
    value = JSON.parse(json)
  } catch {
    throw new StoredError(what, "it is not JSON")
  }
  const { error } = shape.safeParse(value)
  if (!error) return value as z.output<S>
  const [{ code, path }] = error.issues
  throw new StoredError(what, `${code} in ${String(path[0] ?? "it")}`)
}
/** Checked on every read, so an old or broken row can never pass as the right type. A list uses `readable` instead. */
const json = <S extends z.ZodType>(shape: S, what: string) =>
  customType<{ data: z.output<S>; driverData: string }>({
    dataType: () => "text",
    toDriver: (value) => JSON.stringify(value),
    fromDriver: (stored) => readJson(shape, stored, what),
  })()
/** For lists: one row that does not fit is left out and logged, and the others are still shown. */
export const readable = <T, R>(rows: T[], read: (row: T) => R): R[] =>
  rows.flatMap((row) => {
    try {
      return [read(row)]
    } catch (error) {
      if (!(error instanceof StoredError)) throw error
      console.error(error.message, (row as { id?: string }).id)
      return []
    }
  })

/** In whose limits something counts. Both are hashes. */
export const Counted = z.object({ guest: z.string(), network: z.string() })
/** What a run found. */
export const RunResult = z.object({
  readings: Readings.nullable(),
  matches: z.array(MatchSet),
  answers: z.array(AskAnswer),
  evaluation: Evaluation.nullable(),
})
export const TestFiles = z.array(
  z.object({
    id: z.string(),
    name: z.string(),
    document: z.string().nullable(),
  })
)
/** `ExtraAmount` of shared/helper-types.ts: printed amounts that are read although the rule does not use them. */
export const ExtraAmounts = z.array(
  z.object({
    field: ScalarField,
    label: z.string(),
    kind: z.enum([
      "subtotal",
      "tax",
      "service",
      "discount",
      "total",
      "other",
    ]),
  })
)

const flag = () => integer({ mode: "boolean" })
const verdict = () => text().$type<z.infer<typeof Verdict>>()
const delivery = ["pending", "sent", "failed", "skipped_test"] as const

// ---------------------------------------------------------------- workflows
export const workflows = sqliteTable(
  "workflows",
  {
    id: text().primaryKey(),
    status: text({ enum: ["draft", "live", "paused"] })
      .notNull()
      .default("draft"),
    version: integer().notNull().default(1),
    definition: json(WorkflowDefinition, "workflows.definition").notNull(),
    email_token: text().notNull().unique(),
    api_key_hash: text(),
    created_at: text().notNull(),
    updated_at: text().notNull(),
    /** Visitors see only public workflows, and those of guests. */
    public: flag().notNull().default(false),
    /** SHA-256 of the id in the cookie of the visitor who made it, null for the owner. */
    guest: text(),
  },
  (t) => [
    index("workflows_by_guest")
      .on(t.guest, t.created_at)
      .where(sql`${t.guest} IS NOT NULL`),
  ]
)
const workflowId = () =>
  text()
    .notNull()
    .references(() => workflows.id, { onDelete: "cascade" })
export const workflow_versions = sqliteTable(
  "workflow_versions",
  {
    workflow_id: workflowId(),
    version: integer().notNull(),
    definition: json(
      WorkflowDefinition,
      "workflow_versions.definition"
    ).notNull(),
    created_at: text().notNull(),
  },
  (t) => [primaryKey({ columns: [t.workflow_id, t.version] })]
)
/** A guest's own key and email address for a workflow. */
export const guest_access = sqliteTable(
  "guest_access",
  {
    workflow_id: workflowId(),
    guest: text().notNull(),
    counted: json(Counted, "guest_access.counted").notNull(),
    api_key_hash: text().unique(),
    email_token: text().unique(),
    created_at: text().notNull(),
  },
  (t) => [primaryKey({ columns: [t.workflow_id, t.guest] })]
)
export const test_cases = sqliteTable(
  "test_cases",
  {
    id: text().primaryKey(),
    workflow_id: workflowId(),
    name: text().notNull(),
    expected: verdict().notNull(),
    files: json(TestFiles, "test_cases.files").notNull(),
    created_at: text().notNull(),
    /** The amounts that the rule helper named on this paper. */
    extras: json(ExtraAmounts, "test_cases.extras").notNull().default([]),
  },
  (t) => [index("tests_by_workflow").on(t.workflow_id, t.created_at)]
)

// ---------------------------------------------------------------- papers
export const files = sqliteTable("files", {
  id: text().primaryKey(),
  sha256: text().notNull(),
  name: text().notNull(),
  mime: text().notNull(),
  size: integer().notNull(),
  pages: integer(),
  created_at: text().notNull(),
})
/** Files that R2 still has to delete. The database has forgotten them already. */
export const trash = sqliteTable("trash", { id: text().primaryKey() })

// ---------------------------------------------------------------- runs
export const runs = sqliteTable(
  "runs",
  {
    id: text().primaryKey(),
    workflow_id: workflowId(),
    version: integer().notNull(),
    mode: text({ enum: ["test", "live"] }).notNull(),
    source: text({ enum: ["website", "email", "api", "workflow"] }).notNull(),
    status: text({ enum: ["queued", "running", "done", "failed"] })
      .notNull()
      .default("queued"),
    verdict: verdict(),
    reason: text(),
    expected: verdict(),
    test_case_id: text(),
    needs_review: flag().notNull().default(false),
    dedupe_key: text(),
    result: json(RunResult, "runs.result"),
    review: json(Review, "runs.review"),
    explanation: json(Explanation, "runs.explanation"),
    error: text(),
    created_at: text().notNull(),
    finished_at: text(),
    duration_ms: integer(),
    /** Those already counted against the daily limit. */
    pages: integer().notNull().default(0),
    /** The run whose action started this one, and the workflows that ran before it in the chain. */
    started_by: text().references((): AnySQLiteColumn => runs.id, {
      onDelete: "set null",
    }),
    chain: json(z.array(z.string()), "runs.chain").notNull().default([]),
    /** When "Run all" was pressed. Tests run together are one round. */
    test_round: text(),
    /** Who sent the papers. */
    guest: text(),
    /** Whose limits it counts in. Also set on public runs of sample papers. Emptied after a day. */
    counted: json(Counted, "runs.counted"),
    /** The day that the rule took for "today", and where that was. Null on older runs: they used the UTC day. */
    today: text(),
    time_zone: text(),
    /** Amounts to read that the rule does not use yet. Null on an ordinary run. */
    also_read: json(ExtraAmounts, "runs.also_read"),
  },
  (t) => [
    uniqueIndex("runs_dedupe")
      .on(t.workflow_id, t.dedupe_key)
      .where(sql`${t.dedupe_key} IS NOT NULL`),
    index("runs_by_workflow").on(
      t.workflow_id,
      t.mode,
      sql`${t.created_at} DESC`,
      t.id
    ),
    index("runs_by_time").on(t.workflow_id, sql`${t.created_at} DESC`, t.id),
    index("runs_waiting")
      .on(sql`${t.created_at} DESC`, t.id)
      .where(sql`${t.needs_review} = 1`),
    index("runs_queued")
      .on(t.created_at)
      .where(sql`${t.status} = 'queued'`),
    index("runs_by_test")
      .on(t.test_case_id, sql`${t.created_at} DESC`)
      .where(sql`${t.test_case_id} IS NOT NULL`),
    index("runs_by_starter")
      .on(t.started_by)
      .where(sql`${t.started_by} IS NOT NULL`),
    index("runs_by_round")
      .on(t.workflow_id, t.test_round)
      .where(sql`${t.test_round} IS NOT NULL`),
    index("runs_by_guest")
      .on(t.guest, t.created_at)
      .where(sql`${t.guest} IS NOT NULL`),
  ]
)
const runId = () =>
  text()
    .notNull()
    .references(() => runs.id, { onDelete: "cascade" })
export const run_files = sqliteTable(
  "run_files",
  {
    run_id: runId(),
    file_id: text()
      .notNull()
      .references(() => files.id),
    position: integer().notNull(),
    document: text(),
  },
  (t) => [
    primaryKey({ columns: [t.run_id, t.position] }),
    index("run_files_by_file").on(t.file_id),
  ]
)
export const run_steps = sqliteTable(
  "run_steps",
  {
    run_id: runId(),
    seq: integer().notNull(),
    kind: text({
      enum: ["prepare", "sort", "read", "match", "ask", "decide", "act"],
    }).notNull(),
    title: text().notNull(),
    status: text({ enum: ["running", "done", "failed"] }).notNull(),
    ms: integer(),
    detail: text(),
  },
  (t) => [primaryKey({ columns: [t.run_id, t.seq] })]
)
export const deliveries = sqliteTable(
  "deliveries",
  {
    id: text().primaryKey(),
    run_id: runId(),
    action_id: text().notNull(),
    type: text().$type<z.infer<typeof ActionType>>().notNull(),
    target: text().notNull(),
    status: text({ enum: delivery }).notNull(),
    attempts: integer().notNull().default(0),
    response: text(),
    updated_at: text().notNull(),
    /** The start of what a webhook address answered. */
    reply: text(),
  },
  (t) => [unique().on(t.run_id, t.action_id)]
)

// ---------------------------------------------------------------- emails
/** What became of the last emails from approved senders and to guests. No address, no file name, no text. */
export const emails = sqliteTable(
  "emails",
  {
    id: text().primaryKey(),
    workflow_id: workflowId(),
    guest: text(),
    run_id: text().references(() => runs.id, { onDelete: "cascade" }),
    reason: text(),
    reply: text({ enum: delivery }),
    attempts: integer().notNull().default(0),
    response: text(),
    created_at: text().notNull(),
  },
  (t) => [index("emails_by_time").on(t.created_at)]
)
export const email_counts = sqliteTable("email_counts", {
  reason: text().primaryKey(),
  count: integer().notNull(),
  last_at: text().notNull(),
})

// ---------------------------------------------------------------- limits and settings
export const day_use = sqliteTable(
  "day_use",
  {
    day: text().notNull(),
    kind: text().notNull(),
    who: text().notNull(),
    used: real().notNull(),
  },
  (t) => [primaryKey({ columns: [t.day, t.kind, t.who] })]
)
export const usage = sqliteTable("usage", {
  day: text().primaryKey(),
  pages: integer().notNull().default(0),
})
export const login_tries = sqliteTable("login_tries", {
  address: text().primaryKey(),
  started_at: integer().notNull(),
  tries: integer().notNull(),
})
export const settings = sqliteTable("settings", {
  key: text().primaryKey(),
  value: text().notNull(),
})
