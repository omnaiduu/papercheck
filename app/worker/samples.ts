/** What visitors may see. Papers are private, except the invented sample papers that everyone can download anyway. */
import { isNotNull, isNull, sql, type SQL } from "drizzle-orm"
import { alias, type SQLiteColumn } from "drizzle-orm/sqlite-core"
import samples from "../seed/samples.json"
import type { Viewer } from "./auth"
import { files, run_files, runs, test_cases, workflows } from "./schema"

/** SHA-256 to file name. */
export const SAMPLES = new Map(
  Object.entries(samples.files).map(([name, f]) => [f.sha256, name])
)
const LIST = sql.raw([...SAMPLES.keys()].map((hash) => `'${hash}'`).join())

/** The run and the test case that a query is about. The conditions below only work on these two. */
export const r = alias(runs, "r")
export const t = alias(test_cases, "t")

/**
 * Around every condition with a query inside it. Without it Drizzle takes the table names away from a condition that stands
 * in the SELECT list of a query on one table, and "id" would then mean the id of another table.
 */
const whole = (condition: SQL) => sql<number>`(${condition})`
const PUBLIC = (id: SQLiteColumn) =>
  sql`EXISTS (SELECT 1 FROM ${workflows} WHERE ${workflows.id} = ${id} AND ${workflows.public} = 1 AND ${workflows.guest} IS NULL)`
const isMe = (column: SQLiteColumn, { guest }: Viewer) =>
  guest ? sql`${column} = ${guest}` : sql`0`

/** For a run `r` that this person may see: any for the owner, else their own, or one with only sample papers. */
export const runShown = (viewer: Viewer) =>
  whole(
    viewer.owner
      ? sql`1`
      : sql`${isMe(r.guest, viewer)} OR (${r.guest} IS NULL AND ${PUBLIC(r.workflow_id)} AND NOT EXISTS (
          SELECT 1 FROM ${run_files} JOIN ${files} ON ${files.id} = ${run_files.file_id}
          WHERE ${run_files.run_id} = ${r.id} AND ${files.sha256} NOT IN (${LIST})))`
  )
/** The same for a test case `t`. Those of a guest workflow are for its maker. */
export const testShown = (viewer: Viewer) =>
  whole(
    viewer.owner
      ? sql`1`
      : sql`EXISTS (SELECT 1 FROM ${workflows} WHERE ${workflows.id} = ${t.workflow_id} AND ${isMe(workflows.guest, viewer)})
          OR (${PUBLIC(t.workflow_id)} AND CASE WHEN json_valid(${t.files}) THEN NOT EXISTS (
          SELECT 1 FROM json_each(${t.files}) xt LEFT JOIN ${files} ON ${files.id} = xt.value ->> 'id'
          WHERE ${files.sha256} IS NULL OR ${files.sha256} NOT IN (${LIST})) ELSE 0 END)`
  )
/** What belongs in a list of runs. The owner's own lists leave out the runs of guests. */
export const runListed = (viewer: Viewer, guests: boolean | "all" = false) =>
  !viewer.owner || guests === "all"
    ? runShown(viewer)
    : guests
      ? isNotNull(r.guest)
      : isNull(r.guest)
