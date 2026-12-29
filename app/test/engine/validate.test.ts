import { describe, expect, it, test } from "vitest"
import { validateDefinition } from "@shared/validate"
import type { Action, Expr, Field, WorkflowDefinition } from "@shared/types"
import { c, def, f, FIELDS } from "./helpers"
import { ALL } from "./workflows"

const errorsOf = (d: unknown): string[] => {
  const got = validateDefinition(d)
  if (got.ok) return []
  expect(got.errors.length, "a refusal gives at least one error").toBeGreaterThan(0)
  for (const e of got.errors) expect(e.trim()).not.toBe("")
  return got.errors
}
const refuses = (d: unknown) => expect(errorsOf(d), "must be refused").not.toEqual([])
const accepts = (d: unknown) => expect(errorsOf(d)).toEqual([])
const good: Expr = { le: [f("asked"), f("allowed")] }
const L = "form.lines", S = "slip.lines"
const inRow = (check: unknown) => ({ every: { table: L, check } })
const without = (table: string): Field[] => FIELDS.map((x) => {
  if (x.type !== "table" || x.name !== table) return x
  const copy = structuredClone(x)
  delete copy.itemColumn
  return copy
})

describe("accepts", () => {
  test.each(Object.entries(ALL))("the %s workflow, unchanged", (_name, d) => {
    expect(validateDefinition(d)).toEqual({ ok: true, definition: d })
  })
  test.each<[string, Expr]>([
    ["a date compared with a written date", { ge: [f("from"), c("2026-01-01")] }],
    ["a date compared with today", { ge: [f("from"), { today: true }] }],
    ["money compared with a number", { le: [f("price"), f("asked")] }],
    ["present on any type", { present: { field: "form.price" } }],
    ["is_true on a yes/no field", { is_true: { field: "form.signed" } }],
    ["a column inside sum where", { ge: [{ sum: { table: L, col: "cost", where: { gt: [{ col: "qty" }, c(1)] } } }, c(1)] }],
    ["the same question twice, with its papers in another order", { or: [
      { ask: { id: "a", documents: ["form", "slip"], question: "Do they agree?" } }, { ask: { id: "a", documents: ["slip", "form"], question: "Do they agree?" } }] }],
    ["a tolerance", { eq: [f("asked"), f("allowed")], allow: { abs: 1, pct: 2 } }],
  ])("%s", (_name, formula) => accepts(def(formula)))
})

describe("refuses a formula with", () => {
  test.each<[string, unknown]>([
    ["an unknown operation", { roughly: [f("asked"), c(1)] }],
    ["an unknown value operation", { le: [{ average: [f("asked")] }, c(1)] }],
    ["an unknown operation deep inside", { and: [good, { not: { or: [good, { xor: [good, good] }] } }] }],
    ["an empty and", { and: [] }],
    ["an empty or", { or: [] }],
    ["an empty and deep inside", { if: [good, { and: [] }] }],
    ["nothing in it", {}],
    ["two operations in one place", { and: [good], or: [good] }],
    ["text instead of a formula", "asked <= allowed"],
    ["null", null],
    ["a comparison with one side", { le: [f("asked")] }],
    ["a comparison with three sides", { le: [c(1), f("asked"), c(9)] }],
    ["an if without a then", { if: [good] }],
    ["a misspelled field", { le: [{ field: "form.askd" }, c(1)] }],
    ["a field without its paper", { le: [{ field: "asked" }, c(1)] }],
    ["present on an undeclared field", { present: { field: "form.stamp" } }],
    ["present on a yes/no field: a \"no\" is there too", { present: { field: "form.signed" } }],
    ["missing on a yes/no field", { missing: { field: "form.signed" } }],
    ["present on a yes/no column", inRow({ present: { col: "checked" } })],
    ["is_true on text", { is_true: { field: "form.city" } }],
    ["is_true on a number", { is_true: { field: "form.asked" } }],
    ["is_true on a text column", inRow({ is_true: { col: "item" } })],
    ["days between numbers", { ge: [{ days: [f("asked"), f("allowed")] }, c(1)] }],
    ["text in a sum of values", { ge: [{ add: [f("city"), c(1)] }, c(1)] }],
    ["a date compared with a number", { ge: [f("from"), c(5)] }],
    ["text compared with a number field", { eq: [f("city"), f("asked")] }],
    ["the sum of a text column", { ge: [{ sum: { table: L, col: "item" } }, c(1)] }],
    ["a column outside a table", { le: [{ col: "qty" }, c(1)] }],
    ["present on a column outside a table", { present: { col: "qty" } }],
    ["a misspelled column", inRow({ le: [{ col: "qtty" }, c(1)] })],
    ["a misspelled column in sum", { ge: [{ sum: { table: L, col: "price" } }, c(1)] }],
    ["a column of the other table", { every: { table: S, check: { ge: [{ col: "cost" }, c(1)] } } }],
    ["every over an unknown table", { every: { table: "form.rows", check: { present: { col: "item" } } } }],
    ["a table without its paper", { every: { table: "lines", check: { present: { col: "item" } } } }],
    ["count of an unknown table", { ge: [{ count: { table: "form.rows" } }, c(1)] }],
    ["every over a single field", { every: { table: "form.city", check: good } }],
    ["a table used as a single value", { ge: [{ field: L }, c(1)] }],
    ["has_match with an unknown table", inRow({ has_match: { table: "slip.rows" } })],
    ["has_match outside a row", { has_match: { table: S } }],
    ["matched outside a row", { ge: [{ matched: { table: S, col: "qty" } }, c(1)] }],
    ["matched with a misspelled column", inRow({ le: [{ col: "qty" }, { matched: { table: S, col: "qtty" } }] })],
    ["ask about an undeclared paper", { ask: { id: "a", documents: ["lease"], question: "Is it dated?" } }],
    ["two questions with one id", { and: [
      { ask: { id: "a", documents: ["form"], question: "Is it dated?" } }, { ask: { id: "a", documents: ["form"], question: "Is it stamped?" } }] }],
    ["one id for the same question about two papers", { and: [
      { ask: { id: "a", documents: ["form"], question: "Is it signed?" } }, { ask: { id: "a", documents: ["slip"], question: "Is it signed?" } }] }],
  ])("%s", (_name, formula) => refuses(def(formula as Expr)))

  test.each([["this table", L], ["the other table", S]])("matched when %s has no item column", (_name, t) => {
    refuses(def(inRow({ le: [{ col: "qty" }, { matched: { table: S, col: "qty" } }] }) as Expr, { fields: without(t) }))
    refuses(def(inRow({ has_match: { table: S } }) as Expr, { fields: without(t) }))
  })
  it("no matching, so no item column is needed", () => accepts(def(inRow({ le: [{ col: "qty" }, c(9)] }) as Expr, { fields: without(L) })))
  it("present on a yes/no field, and the error says what to use", () => {
    expect(errorsOf(def({ present: { field: "form.signed" } })).join(" ")).toContain("is_true")
  })
  it("a misspelled field, and the error names it", () => {
    expect(errorsOf(def({ le: [{ field: "form.askd" }, c(1)] })).join(" ")).toContain("form.askd")
  })
})

describe("refuses names", () => {
  const extra = (field: unknown) => def(good, { fields: [...FIELDS, field as Field] })
  const docs = def(good).documents
  test.each<[string, WorkflowDefinition]>([
    ["the same field twice", extra({ name: "form.asked", type: "text", description: "again" })],
    ["a table named like a field", extra({ name: "form.city", type: "table", description: "again", columns: [{ name: "a", type: "text", description: "a" }] })],
    ["the same column twice", extra({ name: "form.more", type: "table", description: "more", columns: [
      { name: "a", type: "text", description: "a" }, { name: "a", type: "number", description: "b" }] })],
    ["the same paper twice", def(good, { documents: [...docs, docs[0]!] })],
    ["a field of an undeclared paper", extra({ name: "lease.rent", type: "money", description: "rent" })],
    ["a field without a paper", extra({ name: "rent", type: "money", description: "rent" })],
    ["an unknown field type", extra({ name: "form.rent", type: "currency", description: "rent" })],
    ["an item column that does not exist", extra({ name: "form.more", type: "table", description: "more", itemColumn: "b", columns: [
      { name: "a", type: "text", description: "a" }] })],
    ["a paper key with capitals and spaces", def(good, { documents: [...docs, { key: "Sales Order", label: "Order", description: "An order" }] })],
  ])("%s", (_name, d) => refuses(d))
})

describe("actions", () => {
  const withAction = (a: Partial<Action>) => def(good, { actions: [{ id: "a1", when: ["problem"], type: "webhook", target: "https://hooks.example.com/x", ...a }] })
  test.each<[string, Partial<Action>]>([
    ["an https webhook", {}],
    ["an https webhook that writes port 443", { target: "https://hooks.example.com:443/x" }],
    ["an email", { type: "email", target: "owner@example.com", subject: "{{workflow}}: {{verdict}}", body: "{{reason}} {{link}}" }],
    ["the id of another workflow", { type: "workflow", target: "V1StGXR8_Z5jdHi6B-myT", name: "Second check" }],
  ])("accepts %s", (_name, a) => accepts(withAction(a)))
  test.each<[string, Partial<Action>]>([
    ["http", { target: "http://hooks.example.com/x" }],
    ["another scheme", { target: "ftp://hooks.example.com/x" }],
    ["not an address", { target: "my server" }],
    ["localhost", { target: "https://localhost/x" }],
    ["an IP address", { target: "https://10.0.0.5/x" }],
    ["an IP address written as one number", { target: "https://2130706433/x" }],
    ["an IPv6 address", { target: "https://[::1]/x" }],
    [".local", { target: "https://printer.local/x" }],
    [".internal", { target: "https://metadata.google.internal/x" }],
    ["another port", { target: "https://hooks.example.com:8443/x" }],
    ["an email without @", { type: "email", target: "owner.example.com" }],
    ["an email with a hidden second line", { type: "email", target: "owner@example.com\nBcc: all@example.com" }],
    ["an email action with a web address", { type: "email", target: "https://hooks.example.com/x" }],
    ["a workflow action with a web address", { type: "workflow" }],
    ["a workflow action without a target", { type: "workflow", target: "" }],
    ["an unknown type", { type: "sms" as Action["type"] }],
    ["an unknown verdict", { when: ["maybe" as "pass"] }],
  ])("refuses %s", (_name, a) => refuses(withAction(a)))
})

describe("anything that is not a workflow is refused without throwing", () => {
  test.each<[string, unknown]>([
    ["null", null], ["undefined", undefined], ["text", "{}"], ["a number", 5], ["a list", []], ["an empty object", {}],
    ["no formula", { ...def(good), formula: undefined }],
    ["fields that are not a list", { ...def(good), fields: "form.asked" }],
    ["a field that is null", { ...def(good), fields: [null] }],
    ["documents that are missing", { ...def(good), documents: undefined }],
  ])("%s", (_name, d) => refuses(d))
})
