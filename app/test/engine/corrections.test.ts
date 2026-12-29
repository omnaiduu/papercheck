import { describe, expect, it } from "vitest"
import { applyCorrections } from "@shared/engine"
import type { Expr } from "@shared/types"
import { c, check, def, f, found, readingsOf, table, unreadable, type Papers } from "./helpers"

const definition = def({ le: [f("asked"), c(10)] })
const papers: Papers = {
  cells: { "form.asked": unreadable, "form.from": found("2026-03-01", "1 March 2026"), "form.city": "Pune" },
  tables: { "form.lines": table([{ item: "Pen", qty: 5 }, { item: "Ink", qty: unreadable }]) },
}
const fix = (corrections: Record<string, string>) => applyCorrections(readingsOf(papers), corrections, definition)

describe("applyCorrections", () => {
  it("puts in the typed value and keeps the first reading", () => {
    expect(fix({ "form.asked": "8" }).cells["form.asked"]).toMatchObject({
      status: "found", value: 8, correctedBy: "person", original: { status: "unreadable", value: null, source: null },
    })
  })
  it("parses by the type of the field", () => {
    expect(fix({ "form.from": "29/12/2026" }).cells["form.from"]).toMatchObject({
      status: "found", value: "2026-12-29", original: { value: "2026-03-01", source: "1 March 2026" },
    })
  })
  it('corrects one cell of a table, written as "table[row].col" with rows from 0', () => {
    const { rows } = fix({ "form.lines[1].qty": "1,250" }).tables["form.lines"]!
    expect(rows[1]!.qty).toMatchObject({ status: "found", value: 1250, correctedBy: "person" })
    expect(rows[0]!.qty).toEqual(found(5))
  })
  it("leaves everything else alone and does not change its input", () => {
    const before = readingsOf(papers), copy = structuredClone(before)
    const after = applyCorrections(before, { "form.asked": "8", "form.lines[1].qty": "3" }, definition)
    expect(before).toEqual(copy)
    expect(after.cells["form.city"]).toEqual(found("Pune"))
  })
  it("keeps the very first reading when corrected twice", () => {
    const twice = applyCorrections(fix({ "form.asked": "8" }), { "form.asked": "9" }, definition)
    expect(twice.cells["form.asked"]).toMatchObject({ value: 9, original: { status: "unreadable" } })
  })
  it("does not accept a value that does not fit the type", () => {
    expect(fix({ "form.asked": "plenty" }).cells["form.asked"]).toMatchObject({ status: "ambiguous", value: null })
  })
  it("ignores names and rows that do not exist, without throwing", () => {
    const got = fix({ "form.nothing": "1", "form.lines[9].qty": "1", "form.lines[0].nothing": "1", "": "1", "form.lines[x].qty": "1" })
    expect(got.tables["form.lines"]!.rows).toHaveLength(2)
    expect(got.cells["form.asked"]).toEqual(unreadable)
  })
  it("with no corrections returns the same readings", () => expect(fix({})).toEqual(readingsOf(papers)))
  it("changes the verdict", () => {
    const rule: Expr = { le: [f("asked"), c(10)] }
    expect(check(def(rule), papers).verdict).toBe("not_sure")
    expect(check(def(rule), { cells: fix({ "form.asked": "8" }).cells }).verdict).toBe("pass")
    expect(check(def(rule), { cells: fix({ "form.asked": "12" }).cells }).verdict).toBe("problem")
  })
})
