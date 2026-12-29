/** One stored row that does not fit must not take the rest of a page with it, and can still be deleted. */
import { beforeEach, expect, it, vi } from "vitest"
import type { RunSummary, TestCase, WorkflowSummary } from "../../shared/types"
import { setModelForTests } from "../../worker/model"
import { insertRows } from "../../worker/orm"
import * as t from "../../worker/schema"
import {
  asOwner,
  env,
  formDef,
  fresh,
  goodForm,
  mutate,
  newWorkflow,
  query,
  runToEnd,
  scripted,
  uploadForm,
} from "./helpers"

beforeEach(async () => {
  await fresh()
  setModelForTests(scripted({ read: goodForm }))
  vi.spyOn(console, "error").mockImplementation(() => {})
})

const data = async <T>(name: Parameters<typeof query>[0], input?: unknown) => {
  const r = await asOwner(query(name, input))
  expect(r.status, await r.clone().text()).toBe(200)
  return (await r.json()) as T
}
const ids = (list: { id: string }[]) => list.map((x) => x.id)
const spoil = (sql: string, ...values: string[]) =>
  env.DB.prepare(sql)
    .bind(...values)
    .run()

async function withRun() {
  const { id } = await newWorkflow()
  return { id, run: await runToEnd(id, [{}]) }
}
const saveTest = async (id: string) =>
  (await (
    await asOwner(`/api/workflows/${id}/tests`, {
      method: "POST",
      body: uploadForm([{}], { name: "A test", expected: "pass" }),
    })
  ).json()) as TestCase

for (const bad of ["not JSON", "{}"]) {
  it(`leaves a workflow with the rule "${bad}" out of the lists`, async () => {
    const good = await withRun()
    const broken = await withRun()
    await spoil(
      "UPDATE workflows SET definition = ? WHERE id = ?",
      bad,
      broken.id
    )
    await spoil(
      "UPDATE workflow_versions SET definition = ? WHERE workflow_id = ?",
      bad,
      broken.id
    )
    const listed = ids(await data<WorkflowSummary[]>("workflows.list"))
    expect(listed).toContain(good.id)
    expect(listed).not.toContain(broken.id)
    const runs = ids(await data<RunSummary[]>("runs.list", {}))
    expect(runs).toContain(good.run.id)
    expect(runs).not.toContain(broken.run.id)
  })

  it(`deletes a workflow with the rule "${bad}" and its papers`, async () => {
    const { id, run } = await withRun()
    await spoil("UPDATE workflows SET definition = ? WHERE id = ?", bad, id)
    const r = await asOwner(...mutate("workflows.delete", { id }))
    expect(r.status, await r.clone().text()).toBe(200)
    await vi.waitFor(async () =>
      expect(
        await env.DB.prepare("SELECT 1 FROM files WHERE id = ?")
          .bind(run.files[0].id)
          .first()
      ).toBeNull()
    )
  })
}

it("leaves a broken test out, and opens the pages of the others", async () => {
  const { id, run } = await withRun()
  const good = await saveTest(id)
  const broken = await saveTest(id)
  await spoil(
    "UPDATE test_cases SET files = 'not JSON' WHERE id = ?",
    broken.id
  )
  expect(ids(await data<TestCase[]>("tests.list", { workflowId: id }))).toEqual(
    [good.id]
  )
  const page = run.files[0].pages[0].url
  expect((await asOwner(page)).status).toBe(200)
  const r = await asOwner(...mutate("workflows.delete", { id }))
  expect(r.status).toBe(200)
})

it("writes many rows with one statement, and can skip those that are there", async () => {
  const { id } = await newWorkflow(formDef())
  const files = JSON.stringify([
    { id: "f", name: 'it\'s "one"', document: null },
  ])
  const row = (test: string) => ({
    id: test,
    workflow_id: id,
    name: `'); DROP TABLE runs; -- ${test}`,
    expected: "pass" as const,
    files: JSON.parse(files) as (typeof t.test_cases.$inferInsert)["files"],
    created_at: "2026-12-29T00:00:00.000Z",
  })
  // More than the 100 values that D1 takes in one query
  const rows = Array.from({ length: 50 }, (_, i) => row(`${id}-${i}`))
  await insertRows(env, t.test_cases, rows)
  await insertRows(env, t.test_cases, [rows[0], row(`${id}-new`)], "skip")
  await expect(
    Promise.resolve(insertRows(env, t.test_cases, [rows[0]]))
  ).rejects.toThrow()
  const stored = await data<TestCase[]>("tests.list", { workflowId: id })
  expect(stored).toHaveLength(51)
  expect(stored[0]).toMatchObject({
    name: rows[0].name,
    files: rows[0].files,
  })
})
