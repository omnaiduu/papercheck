/** Two numbers whose printed units differ are never compared or added: 100 USD is not 100 rupees. */
import { describe, expect, it, test } from "vitest"
import type { Expr, ValueExpr, Verdict } from "@shared/types"
import { c, check, def, f, found, match, table, verdict } from "./helpers"

const P = "pass", U = "not_sure", X = "problem"
const n = (source: string) => found(Number(/\d+(\.\d+)?/.exec(source)![0]), source)
const L = "form.lines", S = "slip.lines"

describe("comparing", () => {
  test.each<[string, string, Verdict]>([
    ["100 USD", "₹100", U], ["100 kg", "100 g", U], ["10 bags", "10 boxes", U],
    ["Rs. 100", "₹100", P], ["₹100", "100", P], ["10 Bags", "10 bag", P], ["₹100", "Rs 90", X],
  ])("%s at most %s", (a, b, want) => {
    const cells = { "form.price": n(a), "form.asked": n(b) }
    expect(verdict({ le: [f("price"), f("asked")] }, { cells })).toBe(want)
  })
  it("says which units", () => {
    const { reason } = check(def({ eq: [f("price"), f("asked")] }), { cells: { "form.price": n("100 USD"), "form.asked": n("₹100") } })
    expect(reason).toMatch(/USD/)
    expect(reason).toMatch(/₹/)
  })
  it("a number in the rule has no unit", () =>
    expect(verdict({ le: [f("price"), c(100)] }, { cells: { "form.price": n("USD 90") } })).toBe(P))
})

describe("calculating", () => {
  const cells = { "form.price": n("₹100"), "form.asked": n("100 USD"), "form.allowed": n("5 bags") }
  const say = (left: ValueExpr, right: ValueExpr): Expr => ({ le: [left, right] })
  test.each<[string, Expr, Verdict]>([
    ["add", say({ add: [f("price"), f("asked")] }, c(1000)), U],
    ["sub", say({ sub: [f("price"), f("asked")] }, c(1000)), U],
    ["min", say({ min: [f("price"), f("asked")] }, c(1000)), U],
    ["a sum keeps its currency", say({ add: [f("price"), c(1)] }, f("asked")), U],
    ["twice an amount keeps its currency", say({ mul: [f("price"), c(1)] }, f("asked")), U],
    ["a price for each bag, times bags, is an amount", say({ mul: [f("price"), f("allowed")] }, c(500)), P],
    ["bags times a plain price is no number of bags", { eq: [{ mul: [f("allowed"), c(20)] }, f("price")] }, P],
    ["an amount divided by an amount has no currency", { eq: [{ div: [f("price"), f("price")] }, { div: [f("asked"), f("asked")] }] }, P],
  ])("%s", (_name, formula, want) => expect(verdict(formula, { cells })).toBe(want))

  it("does not add up a column with two currencies", () => {
    const formula: Expr = { le: [{ sum: { table: L, col: "cost" } }, c(1000)] }
    const rows = (a: string, b: string) => ({ tables: { [L]: table([{ item: "Rope", cost: n(a) }, { item: "Nail", cost: n(b) }]) } })
    expect(verdict(formula, rows("₹100", "USD 5"))).toBe(U)
    expect(verdict(formula, rows("₹100", "Rs 5"))).toBe(P)
    expect(verdict({ le: [{ sum: { table: L, col: "cost" } }, f("price")] }, { ...rows("₹100", "5"), cells: { "form.price": n("USD 900") } })).toBe(U)
  })
  it("does not add matched rows with two units, or compare them", () => {
    const formula: Expr = { every: { table: L, check: { le: [{ col: "qty" }, { matched: { table: S, col: "qty" } }] } } }
    const papers = (mine: string, ...theirs: string[]) => ({
      tables: { [L]: table([{ item: "Rope", qty: n(mine) }]), [S]: table(theirs.map((q, i) => ({ item: `Rope ${i}`, qty: n(q) }))) },
      matches: [match(L, S, [theirs.map((_, i) => i)])],
    })
    expect(verdict(formula, papers("10 bags", "5 bags", "5 boxes"))).toBe(U)
    expect(verdict(formula, papers("10 bags", "5 boxes", "5 boxes"))).toBe(U)
    expect(verdict(formula, papers("10 bags", "5 bags", "6 bags"))).toBe(P)
  })
})
