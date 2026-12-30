/** The suggested sums on the three sample receipts, read as the app reads them. */
import { beforeEach, expect, it } from "vitest"
import {
  nearMisses,
  suggestChecks,
  tryBroken,
  tryRule,
} from "../../shared/helper"
import type { Example } from "../../shared/helper-types"
import type { Workflow } from "../../shared/types"
import { asOwner, fresh, mutate, query } from "./helpers"

beforeEach(fresh)
const json = async <T>(r: Response | Promise<Response>) =>
  (await (await r).json()) as T

it("asks about MEMBER SAVE, and offers the sum with the discount once it is one", async () => {
  const { workflowId } = await json<{ workflowId: string }>(
    asOwner(...mutate("tests.trySamples"))
  )
  const { definition } = await json<Workflow>(
    asOwner(query("workflows.get", { id: workflowId }))
  )
  const read = () =>
    json<Example[]>(asOwner(query("tests.examples", { workflowId })))
  const before = await read()

  // Plain subtotal plus tax would turn the good receipt 3 into a problem: it is asked about instead
  expect(suggestChecks(definition, before)).toEqual([])
  expect(nearMisses(definition, before)).toEqual([
    {
      id: "near:receipt.also_subtotal receipt.also_tax_10 receipt.total",
      sentence: "Subtotal plus tax equals the total",
      fits: [before[0]!.testId, before[1]!.testId],
      misses: [
        {
          testId: before[2]!.testId,
          difference: 5_000,
          candidates: ["receipt.also_member_save"],
        },
      ],
    },
  ])

  await asOwner(
    ...mutate("tests.setKind", {
      workflowId,
      field: "receipt.also_member_save",
      kind: "discount",
    })
  )
  const examples = await read()
  expect(nearMisses(definition, examples)).toEqual([])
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
