/** The lists that every page asks for must find their rows through an index: the free plan counts every row that is read. */
import { beforeAll, describe, expect, it } from "vitest"
import type { Viewer } from "../../worker/auth"
import { listRuns, listTests, type RunFilter } from "../../worker/db"
import { env, newWorkflow } from "./helpers"

const OWNER: Viewer = { owner: true, guest: null }
const VISITOR: Viewer = { owner: false, guest: null }
const GUEST: Viewer = { owner: false, guest: "a".repeat(64) }

/** Runs `work` and gives how the database finds the rows of each query it sent. */
async function plans(work: (env: Env) => Promise<unknown>): Promise<string[]> {
  const sent: { sql: string; values: unknown[] }[] = []
  const DB = {
    prepare(sql: string) {
      const query = { sql, values: [] as unknown[] }
      sent.push(query)
      const real = env.DB.prepare(sql)
      const bind = (...values: unknown[]) => {
        query.values = values
        return real.bind(...values)
      }
      return { bind, all: () => real.all() }
    },
  }
  await work({ ...env, DB } as unknown as Env)
  return Promise.all(
    sent.map(async ({ sql, values }) =>
      (
        await env.DB.prepare(`EXPLAIN QUERY PLAN ${sql}`)
          .bind(...values)
          .all<{ detail: string }>()
      ).results
        .map((r) => r.detail)
        .join("\n")
    )
  )
}

let id: string
beforeAll(async () => {
  id = (await newWorkflow()).id
})
const planOf = async (viewer: Viewer, filter: RunFilter) =>
  (await plans((e) => listRuns(e, viewer, filter)))[0]

describe.each([
  ["the owner", OWNER],
  ["a visitor", VISITOR],
  ["a guest", GUEST],
])("for %s", (_, viewer) => {
  it("the runs that wait for a person come from their own index, in order", async () => {
    for (const filter of [{}, { before: "2026-12-29" }, { workflowId: id }]) {
      const plan = await planOf(viewer, { review: true, ...filter })
      expect(plan).toMatch(/r USING INDEX runs_waiting/)
      expect(plan).not.toContain("TEMP B-TREE")
    }
  })
  it("the runs of a workflow come in order, without sorting all of them", async () => {
    for (const filter of [{}, { before: "2026-12-29" }, { guests: true }]) {
      const plan = await planOf(viewer, { workflowId: id, ...filter })
      expect(plan).toMatch(/SEARCH r USING INDEX runs_by_time \(workflow_id=\?/)
      expect(plan).not.toContain("TEMP B-TREE")
    }
  })
  it("one kind of run of a workflow is found without reading the others", async () => {
    for (const mode of ["live", "test"] as const)
      expect(await planOf(viewer, { workflowId: id, mode })).toMatch(
        /SEARCH r USING INDEX \w+ \(workflow_id=\? AND mode=\?/
      )
  })
  it("the tests of a workflow and their last runs are found directly", async () => {
    for (const plan of await plans((e) => listTests(e, viewer, id))) {
      expect(plan).toMatch(/SEARCH t USING INDEX tests_by_workflow/)
      expect(plan).not.toMatch(/SCAN (r|t|test_cases|runs)\b/)
    }
  })
})
