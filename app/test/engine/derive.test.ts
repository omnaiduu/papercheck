import { describe, expect, it, test } from "vitest"
import { asksNeeded, fieldsUsed, matchesNeeded } from "@shared/derive"
import type { Expr, TableField } from "@shared/types"
import { c, def, f } from "./helpers"
import { ALL, bill, leave, rental } from "./workflows"

const L = "form.lines", S = "slip.lines"
const names = (e: Expr) => fieldsUsed(def(e)).map((x) => x.name).sort()
const columns = (e: Expr, table: string) => (fieldsUsed(def(e)).find((x) => x.name === table) as TableField).columns.map((x) => x.name)

describe("fieldsUsed", () => {
  test.each<[string, Expr, string[]]>([
    ["one comparison", { le: [f("asked"), c(1)] }, ["form.asked"]],
    ["a field used twice is listed once", { and: [{ le: [f("asked"), c(1)] }, { ge: [f("asked"), c(0)] }] }, ["form.asked"]],
    ["deep inside", { if: [{ not: { present: { field: "form.city" } } }, { or: [{ is_true: { field: "form.signed" } }, { missing: { field: "form.office" } }] }] },
      ["form.city", "form.office", "form.signed"]],
    ["inside values", { ge: [{ max: [{ days: [f("from"), f("until")] }, { div: [f("price"), { sub: [f("asked"), c(1)] }] }] }, c(1)] },
      ["form.asked", "form.from", "form.price", "form.until"]],
    ["in and contains", { and: [{ in: [f("city"), c(["Pune"])] }, { contains: [f("office"), c("x")] }] }, ["form.city", "form.office"]],
    ["sum", { le: [{ sum: { table: L, col: "cost" } }, c(1)] }, [L]],
    ["count", { le: [{ count: { table: L } }, c(1)] }, [L]],
    ["both tables of a match", { every: { table: L, check: { has_match: { table: S } } } }, [L, S]],
    ["a single field inside a row check", { every: { table: L, check: { le: [{ col: "qty" }, f("allowed")] } } }, ["form.allowed", L]],
    ["only a question", { ask: { id: "a", documents: ["form"], question: "Is it dated?" } }, []],
  ])("%s", (_name, formula, want) => expect(names(formula)).toEqual([...want].sort()))

  it("includes every column the formula needs, also in where", () => {
    const e: Expr = { ge: [{ sum: { table: L, col: "cost", where: { is_true: { col: "checked" } } } }, c(1)] }
    expect(columns(e, L)).toEqual(expect.arrayContaining(["cost", "checked"]))
  })
  it("includes the item column on both sides of a match", () => {
    const e: Expr = { every: { table: L, check: { le: [{ col: "qty" }, { matched: { table: S, col: "qty" } }] } } }
    expect(columns(e, L)).toEqual(expect.arrayContaining(["item", "qty"]))
    expect(columns(e, S)).toEqual(expect.arrayContaining(["item", "qty"]))
  })
  it("keeps type and description", () => {
    expect(fieldsUsed(leave)).toContainEqual({ name: "form.start_date", type: "date", description: "first day of leave" })
  })
  test.each(Object.entries(ALL))("the %s workflow uses all its fields", (_name, d) => {
    expect(fieldsUsed(d).map((x) => x.name).sort()).toEqual(d.fields.map((x) => x.name).sort())
  })
})

describe("matchesNeeded", () => {
  const sorted = (d = bill) => matchesNeeded(d).map((m) => `${m.from} > ${m.to}`).sort()
  it("lists each pair once, from the row being checked", () => {
    expect(sorted()).toEqual(["bill.lines > delivery.lines", "bill.lines > order.lines"])
  })
  test.each<[string, Expr]>([
    ["some", { some: { table: L, check: { has_match: { table: S } } } }],
    ["count where", { ge: [{ count: { table: L, where: { has_match: { table: S } } } }, c(1)] }],
    ["sum where", { ge: [{ sum: { table: L, col: "cost", where: { gt: [{ matched: { table: S, col: "qty" } }, c(1)] } } }, c(1)] }],
  ])("finds a match inside %s", (_name, e) => expect(sorted(def(e))).toEqual([`${L} > ${S}`]))
  it("is empty when nothing is matched", () => expect(matchesNeeded(leave)).toEqual([]))
})

describe("asksNeeded", () => {
  it("gives id, papers and question", () => {
    expect(asksNeeded(rental)).toEqual([{ id: "pets", documents: ["lease"], question: "Does the agreement allow the tenant to keep a pet?" }])
  })
  it("lists the same question once", () => {
    const ask: Expr = { ask: { id: "a", documents: ["form"], question: "Is it dated?" } }
    expect(asksNeeded(def({ or: [ask, { not: ask }] }))).toHaveLength(1)
  })
  it("is empty without questions", () => expect(asksNeeded(leave)).toEqual([]))
})
