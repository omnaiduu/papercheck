/** The sample receipts that a conversation can start with. */
import { beforeEach, describe, expect, it } from "vitest"
import type { TestCase, Workflow } from "../../shared/types"
import { validateDefinition } from "../../shared/validate"
import { setModelForTests } from "../../worker/model"
import { asOwner, env, fresh, mutate, query, scripted } from "./helpers"

beforeEach(fresh)

const json = async <T>(r: Response | Promise<Response>) => {
  const got = await r
  expect(got.status, await got.clone().text()).toBeLessThan(300)
  return (await got.json()) as T
}

describe("the sample receipts", () => {
  const trySamples = () =>
    json<{ workflowId: string }>(asOwner(...mutate("tests.trySamples")))

  it("come already read, with no model call and no page counted", async () => {
    const model = scripted({})
    setModelForTests(model)
    const { workflowId } = await trySamples()
    const w = await json<Workflow>(
      asOwner(query("workflows.get", { id: workflowId }))
    )
    expect(w.status).toBe("draft")
    expect(w.definition.sentence).toBe(
      "A receipt passes when the total is at most 55,000."
    )
    expect(validateDefinition(w.definition)).toMatchObject({ ok: true })
    expect(model.calls).toHaveLength(0)
    const used = await env.DB.prepare(
      "SELECT count(*) AS n FROM usage WHERE pages > 0"
    ).first<{ n: number }>()
    expect(used!.n).toBe(0)
    const tests = await json<TestCase[]>(
      asOwner(query("tests.list", { workflowId }))
    )
    expect(tests.map((t) => [t.name, t.expected, t.pages])).toEqual([
      ["Receipt 1", "pass", 1],
      ["Receipt 2", "problem", 1],
      ["Receipt 3", "pass", 1],
    ])
    expect(tests.map((t) => t.lastRun?.verdict)).toEqual([
      "pass",
      "problem",
      "pass",
    ])
    expect(
      (await asOwner(`/api/files/${tests[0]!.files[0]!.id}/1`)).headers.get(
        "Content-Type"
      )
    ).toBe("image/png")
  })
})
