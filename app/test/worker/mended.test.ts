import { describe, expect, it } from "vitest"
import { bareDiscounts } from "../../shared/discount-guard"
import type { WorkflowDefinition } from "../../shared/types"
import { mended } from "../../worker/model"

// Slips that the real model made on 30 December 2026, in 26 of 86 rules it wrote in a conversation
describe("JSON with brackets lost or doubled", () => {
  it("closes what was left open", () => {
    expect(mended('{"and":[{"le":[{"field":"a.b"},{"const":5}]}]')).toEqual({
      and: [{ le: [{ field: "a.b" }, { const: 5 }] }],
    })
    expect(mended('{"and":[{"is_true":{"field":"a.b"}]}')).toEqual({
      and: [{ is_true: { field: "a.b" } }],
    })
  })
  it("goes on with a list that was closed too early", () => {
    expect(mended('{"and":[{"a":1}], {"b":2}]}')).toEqual({
      and: [{ a: 1 }, { b: 2 }],
    })
  })
  it("leaves out a bracket that closes nothing", () => {
    expect(mended('{"is_true":{"field":"a.b"}}}')).toEqual({
      is_true: { field: "a.b" },
    })
  })
  it("never touches words, numbers or brackets inside words", () => {
    expect(mended('{"a":"x ] } \\" [","b":5')).toEqual({ a: 'x ] } " [', b: 5 })
    expect(mended('{"a":"cut of')).toBeUndefined()
    expect(mended('{"a":}')).toBeUndefined()
    expect(mended("yes")).toBeUndefined()
  })
  it("changes nothing in good JSON", () => {
    expect(mended('{"a":[1,{"b":null}]}')).toEqual({ a: [1, { b: null }] })
  })
})

describe("amounts that only speak of a discount", () => {
  const bare = (description: string, name = "amount") =>
    bareDiscounts({
      fields: [{ name: `receipt.${name}`, type: "money", description }],
      formula: { le: [{ field: `receipt.${name}` }, { const: 5 }] },
    } as unknown as WorkflowDefinition)
  it.each([
    "Amount for the item after its discount, as printed",
    "Net amount for the line: base amount minus any discount shown on it",
    "Base amount minus the discount printed on that line. If no discount, the base amount.",
  ])("%s", (d) => expect(bare(d)).toEqual([]))
  it("a discount itself still is one", () => {
    expect(bare("Discount taken off the line, printed as a minus")).toHaveLength(1)
    expect(bare("What is taken off", "discount")).toHaveLength(1)
  })
})
