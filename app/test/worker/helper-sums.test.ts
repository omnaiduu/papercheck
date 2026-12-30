/** The suggested sums on the three sample receipts, read as the app reads them. */
import { beforeEach, expect, it } from "vitest"
import { suggestChecks, tryBroken, tryRule } from "../../shared/helper"
import type { Example } from "../../shared/helper-types"
import type { Workflow } from "../../shared/types"
import { asOwner, fresh, mutate, query } from "./helpers"

beforeEach(fresh)
const json = async <T>(r: Response | Promise<Response>) =>
  (await (await r).json()) as T

it("offers the sum with the discount, and none while MEMBER SAVE is not known as one", async () => {
  const { workflowId } = await json<{ workflowId: string }>(
    asOwner(...mutate("tests.trySamples"))
  )
  const { definition } = await json<Workflow>(
    asOwner(query("workflows.get", { id: workflowId }))
  )
  const examples = await json<Example[]>(
    asOwner(query("tests.examples", { workflowId }))
  )

  const unknown = examples.map((e) => ({
    ...e,
    extras: e.extras.map((a) =>
      a.kind === "discount" ? { ...a, kind: "other" as const } : a
    ),
  }))
  // Plain subtotal plus tax would turn the good receipt 3 into a problem
  expect(suggestChecks(definition, unknown)).toEqual([])

  const [first, ...rest] = suggestChecks(definition, examples)
  expect(rest).toEqual([])
  expect(first!.sentence).toBe(
    "Subtotal plus tax, minus discount, equals the total (discount only when printed). A receipt without subtotal or tax will be “not sure”"
  )
  expect(first!.fits).toEqual(examples.map((e) => e.testId))
  expect(first!.misfits).toEqual([])
  expect(tryRule(first!.definition, examples).map((t) => t.verdict)).toEqual([
    "pass",
    "problem",
    "pass",
  ])

  // A subtotal read as the total, also on a photo cut off there: the new rule lets none pass
  const copies = tryBroken(definition, first!.definition, examples).filter(
    (c) => c.what.includes("subtotal")
  )
  expect(copies).toHaveLength(6)
  expect(copies.some((c) => c.before === "pass")).toBe(true)
  expect(copies.filter((c) => c.after === "pass")).toEqual([])
})
