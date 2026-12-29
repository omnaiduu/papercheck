/** What visitors may see. Papers are private, except the invented sample papers that everyone can download anyway. */
import samples from "../seed/samples.json"

/** SHA-256 to file name. */
export const SAMPLES = new Map(
  Object.entries(samples.files).map(([name, f]) => [f.sha256, name])
)
const LIST = [...SAMPLES.keys()].map((hash) => `'${hash}'`).join()
const PUBLIC = (id: string) =>
  `EXISTS (SELECT 1 FROM workflows WHERE id = ${id} AND public = 1)`

/** SQL for a run `r` that this person may see: any for the owner, else one with only sample papers. */
export const runShown = (owner: boolean) =>
  owner
    ? "1"
    : `(${PUBLIC("r.workflow_id")} AND NOT EXISTS (SELECT 1 FROM run_files xr JOIN files x ON x.id = xr.file_id
         WHERE xr.run_id = r.id AND x.sha256 NOT IN (${LIST})))`
/** The same for a test case `t`. */
export const testShown = (owner: boolean) =>
  owner
    ? "1"
    : `(${PUBLIC("t.workflow_id")} AND NOT EXISTS (SELECT 1 FROM json_each(t.files) xt LEFT JOIN files x
         ON x.id = xt.value ->> 'id' WHERE x.sha256 IS NULL OR x.sha256 NOT IN (${LIST})))`
