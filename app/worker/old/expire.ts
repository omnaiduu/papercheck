/** Deletes what guests made a day ago. Runs every 15 minutes, and again after any fault. */
import { GUEST_HOURS } from "./limits"
import { emptyTrash, UNUSED } from "./papers"

export async function expireGuests(env: Env, at = Date.now()): Promise<void> {
  const cutoff = new Date(at - GUEST_HOURS * 3_600_000).toISOString()
  const run = (sql: string) => env.DB.prepare(sql).bind(cutoff)
  const OLD_WORKFLOWS =
    "SELECT id FROM workflows WHERE guest IS NOT NULL AND created_at < ?1"
  const OLD_RUNS = `SELECT id FROM runs WHERE (guest IS NOT NULL AND created_at < ?1) OR workflow_id IN (${OLD_WORKFLOWS})`
  // One transaction: rows go together with the list of files that R2 has to delete
  await env.DB.batch([
    run(
      `INSERT OR IGNORE INTO trash SELECT file_id FROM run_files WHERE run_id IN (${OLD_RUNS})
       UNION SELECT f.value ->> 'id' FROM test_cases t, json_each(t.files) f WHERE t.workflow_id IN (${OLD_WORKFLOWS})`
    ),
    run(`DELETE FROM runs WHERE id IN (${OLD_RUNS})`),
    run(`DELETE FROM workflows WHERE id IN (${OLD_WORKFLOWS})`),
    env.DB.prepare(
      `DELETE FROM trash WHERE id IN (SELECT id FROM files) AND NOT (${UNUSED("trash.id")})`
    ),
    // Left over when something stopped between storing a paper and making its run
    run(
      `INSERT OR IGNORE INTO trash SELECT id FROM files WHERE created_at < ?1 AND ${UNUSED("files.id")}`
    ),
    env.DB.prepare("DELETE FROM files WHERE id IN (SELECT id FROM trash)"),
    run("DELETE FROM guest_access WHERE created_at < ?1"),
    run("DELETE FROM emails WHERE guest IS NOT NULL AND created_at < ?1"),
    run(
      "UPDATE runs SET counted = NULL WHERE counted IS NOT NULL AND created_at < ?1"
    ),
    run("DELETE FROM day_use WHERE day < substr(?1, 1, 10)"),
    env.DB.prepare("DELETE FROM login_tries WHERE started_at < ?").bind(
      at - 60_000
    ),
  ])
  await emptyTrash(env)
}
