import {
  getWorkflow,
  listTests,
  summaries,
  testFiles,
  testRows,
  type TestRow,
} from "../db"
import { writer } from "../guests"
import { createTestRuns } from "../intake"
import { dropPapers } from "../papers"
import { browserZone } from "../settings"
import { startRuns } from "../starter"
import { editable, editableTest, visible } from "./access"
import { anyone, Id, InWorkflow, router, type Ctx } from "./init"

export const tests = router({
  list: anyone.input(InWorkflow).query(async ({ ctx: { c }, input }) => {
    const { id } = await visible(c, input.workflowId)
    return listTests(c.env, c.get("viewer"), id)
  }),
  delete: anyone.input(Id).mutation(async ({ ctx: { c }, input }) => {
    const test = await editableTest(c, input.id)
    await c.env.DB.prepare("DELETE FROM test_cases WHERE id = ?")
      .bind(test.id)
      .run()
    await dropPapers(
      c.env,
      testFiles(test).map((f) => f.id)
    )
  }),
  run: anyone.input(Id).mutation(async ({ ctx: { c }, input }) => {
    const test = await editableTest(c, input.id)
    return (await runTests(c, test.workflow_id, [test], false))[0]
  }),
  runAll: anyone.input(InWorkflow).mutation(async ({ ctx: { c }, input }) => {
    const { id } = await editable(c, input.workflowId)
    const all = await testRows(c.env, c.get("viewer"), id)
    return runTests(c, id, all, true)
  }),
})
async function runTests(
  c: Ctx["c"],
  workflowId: string,
  tests: TestRow[],
  asRound: boolean
) {
  const found = await getWorkflow(c.env, workflowId)
  const by = await writer(c)
  const zone = browserZone(c)
  const ids = await createTestRuns(c.env, found, tests, asRound, by, zone)
  await startRuns(ids)
  return summaries(c.env, c.get("viewer"), ids)
}
