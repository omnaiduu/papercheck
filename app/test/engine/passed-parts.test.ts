/** What a person sees beside a problem: the parts of the rule that were fine. */
import { describe, expect, it, test } from "vitest"
import samples from "../../seed/samples.json"
import type { Expr, WorkflowDefinition } from "@shared/types"
import { c, check, def, f, match, missing, table, type Papers } from "./helpers"

const L = "form.lines", S = "slip.lines"
const good: Expr = { ge: [f("asked"), c(1)] }
const bad: Expr = { ge: [f("asked"), c(1000)] }
const signed: Expr = { is_true: { field: "form.signed" } }
const papers: Papers = { cells: { "form.asked": 5, "form.signed": true, "form.allowed": missing } }
const said = (formula: Expr, p = papers) => check(def(formula), p).findings.map((x) => [x.verdict, x.text])

describe("a problem", () => {
  it("also lists the parts that passed, after the problem and the doubts", () => {
    const unknown: Expr = { ge: [f("allowed"), c(1)] }
    const got = check(def({ and: [good, signed, unknown, bad] }), papers)
    expect(got.verdict).toBe("problem")
    expect(got.findings.map((x) => x.verdict)).toEqual(["problem", "not_sure", "pass", "pass"])
    expect(got.reason).toBe(got.findings[0]!.text)
  })
  it("lists what passed inside an `and` within the rule", () => {
    expect(said({ and: [{ and: [good, bad] }, signed] }).map(([v]) => v)).toEqual(["problem", "pass", "pass"])
  })
  test.each<[string, Expr]>([
    ["an or", { or: [bad, { and: [good, bad] }] }],
    ["a not", { not: { and: [good, signed] } }],
    ["a not around a problem", { not: { or: [bad, { and: [good, signed] }] } }],
    ["an if", { if: [good, { and: [signed, bad] }] }],
  ])("never lists something as passed from inside %s that failed", (_name, formula) => {
    const got = check(def(formula), papers)
    expect(got.verdict).toBe("problem")
    expect(got.findings.filter((x) => x.verdict === "pass")).toEqual([])
  })
  it("leaves out the rows that passed, and says it once when a whole table passed", () => {
    const rows = Array.from({ length: 11 }, (_, i) => ({ item: `Thing ${i}`, qty: i + 1 }))
    const p: Papers = {
      cells: papers.cells,
      tables: { [L]: table(rows), [S]: table(rows.map((r, i) => (i === 3 ? { ...r, qty: 1 } : r))) },
      matches: [match(L, S, rows.map((_, i) => [i]))],
    }
    const every = (check: Expr): Expr => ({ every: { table: L, check } })
    const same = every({ and: [{ has_match: { table: S } }, { le: [{ col: "qty" }, { matched: { table: S, col: "qty" } }] }] })
    expect(said(same, p)).toHaveLength(1)
    expect(said({ and: [same, every({ ge: [{ col: "qty" }, c(1)] })] }, p)).toEqual([
      ["problem", expect.stringContaining("Thing 3")],
      ["pass", "Checked all 11 rows in list of things and every one fits."],
    ])
  })
  it("the rental sample shows both signatures and what AI answered", () => {
    const { definition } = samples.workflows.find((w) => w.key === "rental")!
    const read = samples.files["rental-high-deposit.png"].readings
    const got = check(definition as WorkflowDefinition, {
      cells: { "agreement.rent": 33500, "agreement.deposit": 67500, "agreement.owner_signed": true, "agreement.renter_signed": true },
      answers: [{ id: "sublet", ...samples.answers["rental-high-deposit.png"].sublet } as never],
    })
    expect(read["agreement.deposit"].source).toBe("67,500.00")
    expect(got.reason).toMatch(/^Security deposit is 67,500, more than /)
    expect(got.findings.map((x) => x.verdict)).toEqual(["problem", "pass", "pass", "pass"])
    expect(got.findings[3]).toMatchObject({ opinion: true })
  })
})
