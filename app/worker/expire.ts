/** Deletes what guests made a day ago. Runs every 15 minutes, and again after any fault. */
import { and, inArray, isNotNull, lt, or, sql } from "drizzle-orm"
import { GUEST_HOURS } from "./limits"
import { eachIn, orm, statement } from "./orm"
import { emptyTrash, unused } from "./papers"
import {
  day_use,
  emails,
  files,
  guest_access,
  login_tries,
  run_files,
  runs,
  test_cases,
  trash,
  workflows,
} from "./schema"

export async function expireGuests(env: Env, at = Date.now()): Promise<void> {
  const cutoff = new Date(at - GUEST_HOURS * 3_600_000).toISOString()
  const db = orm(env)
  const oldWorkflows = db
    .select({ id: workflows.id })
    .from(workflows)
    .where(and(isNotNull(workflows.guest), lt(workflows.created_at, cutoff)))
  const isOldRun = or(
    and(isNotNull(runs.guest), lt(runs.created_at, cutoff)),
    inArray(runs.workflow_id, oldWorkflows)
  )
  const oldRuns = db.select({ id: runs.id }).from(runs).where(isOldRun)
  // One transaction: rows go together with the list of files that R2 has to delete
  await db.batch([
    statement(
      env,
      sql`INSERT OR IGNORE INTO ${trash} SELECT ${run_files.file_id} FROM ${run_files} WHERE ${inArray(run_files.run_id, oldRuns)}
        UNION SELECT f.value ->> 'id' FROM ${test_cases}, ${eachIn(test_cases.files)} f WHERE ${inArray(test_cases.workflow_id, oldWorkflows)}`
    ),
    db.delete(runs).where(isOldRun),
    db.delete(workflows).where(inArray(workflows.id, oldWorkflows)),
    statement(
      env,
      sql`DELETE FROM ${trash} WHERE ${trash.id} IN (SELECT ${files.id} FROM ${files}) AND NOT (${unused(trash.id)})`
    ),
    // Left over when something stopped between storing a paper and making its run
    statement(
      env,
      sql`INSERT OR IGNORE INTO ${trash} SELECT ${files.id} FROM ${files} WHERE ${files.created_at} < ${cutoff} AND ${unused(files.id)}`
    ),
    statement(
      env,
      sql`DELETE FROM ${files} WHERE ${files.id} IN (SELECT ${trash.id} FROM ${trash})`
    ),
    db.delete(guest_access).where(lt(guest_access.created_at, cutoff)),
    db
      .delete(emails)
      .where(and(isNotNull(emails.guest), lt(emails.created_at, cutoff))),
    db
      .update(runs)
      .set({ counted: null })
      .where(and(isNotNull(runs.counted), lt(runs.created_at, cutoff))),
    db.delete(day_use).where(lt(day_use.day, cutoff.slice(0, 10))),
    db.delete(login_tries).where(lt(login_tries.started_at, at - 60_000)),
  ])
  await emptyTrash(env)
}
