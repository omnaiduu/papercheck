import { nanoid } from "nanoid"
import { z } from "zod"
import {
  getWorkflow,
  listTests,
  summaries,
  testFiles,
  testRows,
  type TestRow,
} from "../db"
import { writer } from "../guests"
import { amountsOf, examplesOf, KINDS, setKind } from "../helper"
import { createTestRuns } from "../intake"
import { dropPapers } from "../papers"
import { browserZone } from "../settings"
import { startRuns } from "../starter"
import { deleteTest, setExpected } from "../writes"
import { runnerOf, type Refused } from "../run"
import { Refusal, VERDICTS } from "../errors"
import { editable, editableTest, ownOrPublic, visible } from "./access"
import { anyone, Id, InWorkflow, router, type Ctx } from "./init"

export const tests = router({
  list: anyone.input(InWorkflow).query(async ({ ctx: { c }, input }) => {
    const { id } = await visible(c, input.workflowId)
    return listTests(c.env, c.get("viewer"), id)
  }),
  delete: anyone.input(Id).mutation(async ({ ctx: { c }, input }) => {
    const test = await editableTest(c, input.id)
    await deleteTest(c.env, test.id)
    await dropPapers(
      c.env,
      testFiles(test).map((f) => f.id)
    )
  }),
  run: anyone.input(Id).mutation(async ({ ctx: { c }, input }) => {
    const test = await editableTest(c, input.id)
    return (await runTests(c, test.workflow_id, [test], false))[0]
  }),
  runAll: anyone
    .input(InWorkflow.extend({ alsoRead: z.boolean().optional() }))
    .mutation(async ({ ctx: { c }, input }) => {
      const { id } = await editable(c, input.workflowId)
      const all = await testRows(c.env, c.get("viewer"), id)
      return runTests(c, id, all, true, input.alsoRead)
    }),
  setExpected: anyone
    .input(Id.extend({ expected: z.enum(VERDICTS) }))
    .mutation(async ({ ctx: { c }, input }) => {
      const test = await editableTest(c, input.id)
      await setExpected(c.env, test.id, input.expected)
    }),
  examples: anyone.input(InWorkflow).query(async ({ ctx: { c }, input }) => {
    const { id } = await ownOrPublic(c, input.workflowId)
    return examplesOf(c.env, c.get("viewer"), id)
  }),
  /** The person corrects what a named amount is. */
  setKind: anyone
    .input(
      InWorkflow.extend({ field: z.string().max(200), kind: z.enum(KINDS) })
    )
    .mutation(async ({ ctx: { c }, input }) => {
      await ownOrPublic(c, input.workflowId)
      const { id } = await editable(c, input.workflowId)
      await setKind(c.env, c.get("viewer"), id, input.field, input.kind)
    }),
  /** Names the amounts on the example papers. One request to the AI model, with their pictures. */
  look: anyone.input(InWorkflow).mutation(async ({ ctx: { c }, input }) => {
    await ownOrPublic(c, input.workflowId)
    const { id } = await editable(c, input.workflowId)
    const all = await testRows(c.env, c.get("viewer"), id)
    const by = await writer(c)
    const got = await runnerOf(`look:${id}`).look(
      id,
      all.map((t) => t.id),
      by
    )
    return amountsOf(unrefused(got))
  }),
  /** A new draft with three sample receipts that are read already. */
  trySamples: anyone.mutation(async ({ ctx: { c } }) => {
    const by = await writer(c)
    const runner = runnerOf(`samples:${nanoid()}`)
    return unrefused(await runner.trySamples(by, browserZone(c)))
  }),
})
/** What the Durable Object answered, or its refusal thrown here. */
function unrefused<T extends object>(got: T): Exclude<T, Refused> {
  if (!("refused" in got)) return got as Exclude<T, Refused>
  const { status, code, message } = (got as Refused).refused
  throw new Refusal(status, code, message)
}
async function runTests(
  c: Ctx["c"],
  workflowId: string,
  tests: TestRow[],
  asRound: boolean,
  alsoRead = false
) {
  const found = await getWorkflow(c.env, workflowId)
  const by = await writer(c)
  const zone = browserZone(c)
  const ids = await createTestRuns(
    c.env,
    found,
    tests,
    asRound,
    by,
    zone,
    alsoRead ? amountsOf({ extras: tests.flatMap((t) => t.extras) }) : []
  )
  await startRuns(ids)
  return summaries(c.env, c.get("viewer"), ids)
}
