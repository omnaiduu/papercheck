/** What a hidden row or box does to the answer, from the model's answer for a page to the verdict. A blur elsewhere is not in these answers at all. */
import { expect, it, describe } from "vitest"
import { evaluate } from "@shared/engine"
import type { Expr, MatchSet } from "@shared/types"
import { mergePages, type PageReading } from "../../worker/reader"
import { def, match } from "./helpers"

const F = (value: string) => ({ status: "found", value })
const M = { status: "missing", value: null }
const U = { status: "unreadable", value: null }
type Status = "found" | "missing" | "unreadable"
type Raw = Record<string, { status: string; value: string | null }>
const line = (item: string, qty: string): Raw => ({ item: F(item), qty: F(qty), cost: F(qty), checked: F("yes") })
const list = (rows: Raw[], status: Status = "found") => ({ rows, doubt: "", status })
const page = (document: string, fields: object, tables: object, n = 1) =>
  ({ document, page: n, answer: { fields, tables } }) as PageReading
const verdict = (formula: Expr, pages: PageReading[], matches: MatchSet[] = []) => {
  const d = def(formula)
  return evaluate(d, { readings: mergePages(d, pages), matches, answers: [], today: "2026-06-15" }).verdict
}

const T = [line("a", "5"), line("b", "6")]
const t = { table: "form.lines" }
const slip = { table: "slip.lines" }
const signed = { "form.signed": F("no") }
const big: Expr = { some: { ...t, check: { gt: [{ col: "qty" }, { const: 6 }] } } }

describe("a list with all its rows gives pass, the same list with a covered row gives not sure", () => {
  it.each<[string, Expr]>([
    ["sum at most", { le: [{ sum: { ...t, col: "cost" } }, { const: 20 }] }],
    ["count at most", { le: [{ count: t }, { const: 2 }] }],
    ["every", { every: { ...t, check: { le: [{ col: "qty" }, { const: 6 }] } } }],
    ["not some", { not: big }],
    ["if some", { if: [big, { is_true: { field: "form.signed" } }] }],
  ])("%s", (_, formula) => {
    expect(verdict(formula, [page("form", signed, { "form.lines": list(T) })])).toBe("pass")
    expect(verdict(formula, [page("form", signed, { "form.lines": list(T, "unreadable") })])).toBe("not_sure")
    expect(
      verdict(formula, [page("form", signed, { "form.lines": list(T) }), page("form", signed, { "form.lines": list([], "unreadable") }, 2)]),
      "page 2 is damaged where rows would be"
    ).toBe("not_sure")
    expect(
      verdict(formula, [page("form", signed, { "form.lines": list(T) }), page("form", signed, { "form.lines": list([], "missing") }, 2)]),
      "page 2 clearly has no such list"
    ).toBe("pass")
  })
  it.each<[string, Expr, number[][]]>([
    ["every not has_match", { every: { ...t, check: { not: { has_match: slip } } } }, [[], []]],
    ["matched", { every: { ...t, check: { ge: [{ col: "qty" }, { matched: { ...slip, col: "qty" } }] } } }, [[0], [1]]],
  ])("%s, on the other paper", (_, formula, rows) => {
    const other = (status: Status) =>
      verdict(
        formula,
        [
          page("form", {}, { "form.lines": list(T) }),
          page("slip", {}, { "slip.lines": list([{ item: F("a"), qty: F("5") }, { item: F("b"), qty: F("6") }], status) }),
        ],
        [match("form.lines", "slip.lines", rows)]
      )
    expect(other("found")).toBe("pass")
    expect(other("unreadable")).toBe("not_sure")
  })
  it("a row that is seen still decides", () => {
    const wrong: Expr = { every: { ...t, check: { le: [{ col: "qty" }, { const: 5 }] } } }
    expect(verdict(wrong, [page("form", {}, { "form.lines": list(T, "unreadable") })])).toBe("problem")
  })
  it("a covered cell leaves only what needs it open", () => {
    const rows = [T[0]!, { ...T[1]!, cost: U }]
    const pages = [page("form", {}, { "form.lines": list(rows) })]
    expect(verdict({ le: [{ sum: { ...t, col: "cost" } }, { const: 20 }] }, pages)).toBe("not_sure")
    expect(verdict({ le: [{ count: t }, { const: 2 }] }, pages)).toBe("pass")
  })
})

describe("an empty place gives pass, a covered one gives not sure", () => {
  const city = { field: "form.city" }
  it.each<[string, Expr]>([
    ["missing", { missing: city }],
    ["not present", { not: { present: city } }],
    ["or", { or: [{ missing: city }, { le: [{ field: "form.asked" }, { const: 1 }] }] }],
    ["if present", { if: [{ present: city }, { is_true: { field: "form.signed" } }] }],
  ])("%s", (_, formula) => {
    const read = (cell: object) => verdict(formula, [page("form", { ...signed, "form.asked": F("9"), "form.city": cell }, {})])
    expect(read(M)).toBe("pass")
    expect(read(U)).toBe("not_sure")
  })
})
