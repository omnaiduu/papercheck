/** What visitors may see. Papers are private, except the invented sample papers that everyone can download anyway. */
import samples from "../../seed/samples.json"
import type { Viewer } from "./auth"

/** SHA-256 to file name. */
export const SAMPLES = new Map(
  Object.entries(samples.files).map(([name, f]) => [f.sha256, name])
)
const LIST = [...SAMPLES.keys()].map((hash) => `'${hash}'`).join()
const PUBLIC = (id: string) =>
  `EXISTS (SELECT 1 FROM workflows WHERE id = ${id} AND public = 1 AND guest IS NULL)`

/** SQL: true when the column holds this guest. The hash is ours, so it is safe inside a text. */
const isMe = (column: string, { guest }: Viewer) =>
  guest && /^[0-9a-f]{64}$/.test(guest) ? `${column} = '${guest}'` : "0"

/** SQL for a run `r` that this person may see: any for the owner, else their own, or one with only sample papers. */
export const runShown = (viewer: Viewer) =>
  viewer.owner
    ? "1"
    : `(${isMe("r.guest", viewer)} OR (r.guest IS NULL AND ${PUBLIC("r.workflow_id")} AND NOT EXISTS (
         SELECT 1 FROM run_files xr JOIN files x ON x.id = xr.file_id
         WHERE xr.run_id = r.id AND x.sha256 NOT IN (${LIST}))))`
/** The same for a test case `t`. Those of a guest workflow are for its maker. */
export const testShown = (viewer: Viewer) =>
  viewer.owner
    ? "1"
    : `(EXISTS (SELECT 1 FROM workflows WHERE id = t.workflow_id AND ${isMe("guest", viewer)}) OR (${PUBLIC("t.workflow_id")}
         AND NOT EXISTS (SELECT 1 FROM json_each(t.files) xt LEFT JOIN files x
         ON x.id = xt.value ->> 'id' WHERE x.sha256 IS NULL OR x.sha256 NOT IN (${LIST}))))`
/** What belongs in a list of runs. The owner's own lists leave out the runs of guests. */
export const runListed = (viewer: Viewer, guests: boolean | "all" = false) =>
  !viewer.owner
    ? runShown(viewer)
    : guests === "all"
      ? "1"
      : `r.guest IS ${guests ? "NOT " : ""}NULL`
