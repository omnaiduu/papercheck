import { sql } from "drizzle-orm"
import { type AnySQLiteColumn, customType, index, integer, primaryKey, real, sqliteTable, text, unique, uniqueIndex } from "drizzle-orm/sqlite-core"
import { z } from "zod"

/** JSON kept as text. Checked each time it is read, so an old or broken row cannot pass as the right type. */
export const jsonOf = <S extends z.ZodType>(shape: S) =>
  customType<{ data: z.output<S>; driverData: string }>({
    dataType: () => "text",
    toDriver: (value) => JSON.stringify(value),
    fromDriver: (text) => shape.parse(JSON.parse(text)) as z.output<S>,
  })
const Verdict = ["pass", "problem", "not_sure"] as const
const Counted = z.object({ guest: z.string(), network: z.string() })
const flag = (name: string) => integer(name, { mode: "boolean" })

export const workflows = sqliteTable("workflows", {
  id: text().primaryKey(),
  status: text({ enum: ["draft", "live", "paused"] }).notNull().default("draft"),
  version: integer().notNull().default(1),
  definition: text().notNull(),
  email_token: text().notNull().unique(),
  api_key_hash: text(),
  created_at: text().notNull(),
  updated_at: text().notNull(),
  public: flag("public").notNull().default(false),
  guest: text(),
}, (t) => [index("workflows_by_guest").on(t.guest, t.created_at).where(sql`${t.guest} IS NOT NULL`)])

export const workflow_versions = sqliteTable("workflow_versions", {
  workflow_id: text().notNull().references(() => workflows.id, { onDelete: "cascade" }),
  version: integer().notNull(),
  definition: text().notNull(),
  created_at: text().notNull(),
}, (t) => [primaryKey({ columns: [t.workflow_id, t.version] })])

export const files = sqliteTable("files", {
  id: text().primaryKey(), sha256: text().notNull(), name: text().notNull(), mime: text().notNull(),
  size: integer().notNull(), pages: integer(), created_at: text().notNull(),
})

export const runs = sqliteTable("runs", {
  id: text().primaryKey(),
  workflow_id: text().notNull().references(() => workflows.id, { onDelete: "cascade" }),
  version: integer().notNull(),
  mode: text({ enum: ["test", "live"] }).notNull(),
  source: text({ enum: ["website", "email", "api", "workflow"] }).notNull(),
  status: text({ enum: ["queued", "running", "done", "failed"] }).notNull().default("queued"),
  verdict: text({ enum: Verdict }), reason: text(), expected: text({ enum: Verdict }), test_case_id: text(),
  needs_review: flag("needs_review").notNull().default(false),
  dedupe_key: text(), result: text(), review: text(), explanation: text(), error: text(),
  created_at: text().notNull(), finished_at: text(), duration_ms: integer(),
  pages: integer().notNull().default(0),
  started_by: text().references((): AnySQLiteColumn => runs.id, { onDelete: "set null" }),
  chain: text().notNull().default("[]"), test_round: text(), guest: text(), counted: jsonOf(Counted)(),
}, (t) => [
  uniqueIndex("runs_dedupe").on(t.workflow_id, t.dedupe_key).where(sql`${t.dedupe_key} IS NOT NULL`),
  index("runs_by_workflow").on(t.workflow_id, t.mode, sql`${t.created_at} DESC`),
  index("runs_by_test").on(t.test_case_id, sql`${t.created_at} DESC`).where(sql`${t.test_case_id} IS NOT NULL`),
  index("runs_by_starter").on(t.started_by).where(sql`${t.started_by} IS NOT NULL`),
  index("runs_by_round").on(t.workflow_id, t.test_round).where(sql`${t.test_round} IS NOT NULL`),
  index("runs_by_guest").on(t.guest, t.created_at).where(sql`${t.guest} IS NOT NULL`),
])

export const run_files = sqliteTable("run_files", {
  run_id: text().notNull().references(() => runs.id, { onDelete: "cascade" }),
  file_id: text().notNull().references(() => files.id),
  position: integer().notNull(), document: text(),
}, (t) => [primaryKey({ columns: [t.run_id, t.position] }), index("run_files_by_file").on(t.file_id)])

export const run_steps = sqliteTable("run_steps", {
  run_id: text().notNull().references(() => runs.id, { onDelete: "cascade" }),
  seq: integer().notNull(), kind: text().notNull(), title: text().notNull(), status: text().notNull(), ms: integer(), detail: text(),
}, (t) => [primaryKey({ columns: [t.run_id, t.seq] })])

export const test_cases = sqliteTable("test_cases", {
  id: text().primaryKey(),
  workflow_id: text().notNull().references(() => workflows.id, { onDelete: "cascade" }),
  name: text().notNull(), expected: text({ enum: Verdict }).notNull(), files: text().notNull(), created_at: text().notNull(),
})

export const deliveries = sqliteTable("deliveries", {
  id: text().primaryKey(),
  run_id: text().notNull().references(() => runs.id, { onDelete: "cascade" }),
  action_id: text().notNull(), type: text({ enum: ["email", "webhook", "workflow"] }).notNull(), target: text().notNull(),
  status: text({ enum: ["pending", "sent", "failed", "skipped_test"] }).notNull(),
  attempts: integer().notNull().default(0), response: text(), updated_at: text().notNull(), reply: text(),
}, (t) => [unique().on(t.run_id, t.action_id)])

export const usage = sqliteTable("usage", { day: text().primaryKey(), pages: integer().notNull().default(0) })
export const settings = sqliteTable("settings", { key: text().primaryKey(), value: text().notNull() })
export const login_tries = sqliteTable("login_tries", { address: text().primaryKey(), started_at: integer().notNull(), tries: integer().notNull() })
export const guest_access = sqliteTable("guest_access", {
  workflow_id: text().notNull().references(() => workflows.id, { onDelete: "cascade" }),
  guest: text().notNull(), counted: jsonOf(Counted)().notNull(),
  api_key_hash: text().unique(), email_token: text().unique(), created_at: text().notNull(),
}, (t) => [primaryKey({ columns: [t.workflow_id, t.guest] })])
export const day_use = sqliteTable("day_use", {
  day: text().notNull(), kind: text().notNull(), who: text().notNull(), used: real().notNull(),
}, (t) => [primaryKey({ columns: [t.day, t.kind, t.who] })])
export const trash = sqliteTable("trash", { id: text().primaryKey() })
export const emails = sqliteTable("emails", {
  id: text().primaryKey(), workflow_id: text().notNull().references(() => workflows.id, { onDelete: "cascade" }),
  guest: text(), run_id: text().references(() => runs.id, { onDelete: "cascade" }), reason: text(), reply: text(),
  attempts: integer().notNull().default(0), response: text(), created_at: text().notNull(),
}, (t) => [index("emails_by_time").on(t.created_at)])
export const email_counts = sqliteTable("email_counts", { reason: text().primaryKey(), count: integer().notNull(), last_at: text().notNull() })
