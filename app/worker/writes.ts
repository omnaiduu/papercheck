/** What the website changes. Here and not beside the routes, so that the routes can move without the queries. */
import { and, eq, inArray, or, sql } from "drizzle-orm"
import { nanoid } from "nanoid"
import type {
  Explanation,
  Review,
  Verdict,
  WorkflowDefinition,
} from "../shared/types"
import { now, type RunResult } from "./db"
import { notFound } from "./errors"
import { emailToken } from "./guests"
import { eachIn, orm, statement } from "./orm"
import {
  deliveries,
  files,
  run_files,
  runs,
  test_cases,
  workflow_versions,
  workflows,
} from "./schema"

export async function createWorkflow(
  env: Env,
  read: { definition: WorkflowDefinition; public: boolean },
  guest: string | null
): Promise<string> {
  const db = orm(env)
  const id = nanoid()
  const at = now()
  await db.batch([
    db.insert(workflows).values({
      id,
      public: read.public,
      definition: read.definition,
      email_token: emailToken(),
      guest,
      created_at: at,
      updated_at: at,
    }),
    db.insert(workflow_versions).values({
      workflow_id: id,
      version: 1,
      definition: read.definition,
      created_at: at,
    }),
  ])
  return id
}

/** A new rule is a new version and a draft again. */
export async function saveWorkflow(
  env: Env,
  id: string,
  definition: WorkflowDefinition
) {
  const db = orm(env)
  const [changed] = await db.batch([
    db
      .update(workflows)
      .set({
        version: sql`${workflows.version} + 1`,
        status: "draft",
        definition,
        updated_at: now(),
      })
      .where(eq(workflows.id, id)),
    statement(
      env,
      sql`INSERT INTO ${workflow_versions} (workflow_id, version, definition, created_at)
        SELECT id, version, definition, updated_at FROM ${workflows} WHERE id = ${id}`
    ),
  ])
  if (!changed.meta.changes) throw notFound("workflow")
}

/** Gives the papers that may not be needed any more. */
export async function deleteWorkflow(env: Env, id: string): Promise<string[]> {
  const db = orm(env)
  const inRuns = db
    .select({ id: run_files.file_id })
    .from(run_files)
    .innerJoin(runs, eq(runs.id, run_files.run_id))
    .where(eq(runs.workflow_id, id))
  const inTests = sql`EXISTS (SELECT 1 FROM ${test_cases}, ${eachIn(test_cases.files)} f
    WHERE ${test_cases.workflow_id} = ${id} AND f.value ->> 'id' = ${files.id})`
  // Together, so that no run can come in between and lose track of its papers
  const [papers, deleted] = await db.batch([
    db
      .select({ id: files.id })
      .from(files)
      .where(or(inArray(files.id, inRuns), inTests)),
    db
      .delete(workflows)
      .where(eq(workflows.id, id))
      .returning({ id: workflows.id }),
  ])
  if (!deleted.length) throw notFound("workflow")
  return papers.map((f) => f.id)
}

export const setStatus = (
  env: Env,
  id: string,
  change: Pick<typeof workflows.$inferInsert, "status" | "public">
) =>
  orm(env)
    .update(workflows)
    .set({ ...change, updated_at: now() })
    .where(eq(workflows.id, id))
    .run()

export const setKey = (env: Env, id: string, hash: string) =>
  orm(env)
    .update(workflows)
    .set({ api_key_hash: hash })
    .where(eq(workflows.id, id))
    .run()

export const saveExplanation = (
  env: Env,
  runId: string,
  explanation: Explanation
) => orm(env).update(runs).set({ explanation }).where(eq(runs.id, runId)).run()

export const saveReview = (
  env: Env,
  runId: string,
  review: Review,
  result: RunResult
) =>
  orm(env)
    .update(runs)
    .set({ review, result, needs_review: false })
    .where(eq(runs.id, runId))
    .run()

export const setExpected = (env: Env, id: string, expected: Verdict) =>
  orm(env)
    .update(test_cases)
    .set({ expected, unmarked: false })
    .where(eq(test_cases.id, id))
    .run()

export const deleteTest = (env: Env, id: string) =>
  orm(env).delete(test_cases).where(eq(test_cases.id, id)).run()

export const runOfDelivery = async (env: Env, id: string) =>
  (
    await orm(env)
      .select({ run: deliveries.run_id })
      .from(deliveries)
      .where(eq(deliveries.id, id))
      .get()
  )?.run

/** Only one that failed, checked in the same statement. */
export const retryDelivery = async (env: Env, id: string) =>
  (await orm(env)
    .update(deliveries)
    .set({ status: "pending", attempts: 0, updated_at: now() })
    .where(and(eq(deliveries.id, id), eq(deliveries.status, "failed")))
    .returning()
    .get()) ?? null
