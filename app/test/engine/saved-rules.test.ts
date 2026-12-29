/** Rules saved before the validator refused them are still used, so the engine itself must never turn them into a wrong answer. */
import { describe, expect, it, test } from "vitest"
import type { Expr, Verdict } from "@shared/types"
import { answer, check, def, found, missing, table, unreadable, verdict } from "./helpers"

describe("present and missing on a yes/no value", () => {
  const present: Expr = { present: { field: "form.signed" } }
  test.each<[string, ReturnType<typeof found>, Verdict, Verdict]>([
    ["yes", found(true, "signed"), "pass", "problem"],
    ["no", found(false, "not signed"), "not_sure", "not_sure"],
    ["no place for it", missing, "problem", "pass"],
    ["cannot be read", unreadable, "not_sure", "not_sure"],
  ])("%s", (_name, cell, there, notThere) => {
    const cells = { "form.signed": cell }
    expect(verdict(present, { cells })).toBe(there)
    expect(verdict({ missing: { field: "form.signed" } }, { cells })).toBe(notThere)
    expect(verdict({ not: present }, { cells })).toBe(notThere)
  })
  it("in a row", () => {
    const formula: Expr = { every: { table: "form.lines", check: { present: { col: "checked" } } } }
    expect(verdict(formula, { tables: { "form.lines": table([{ item: "Rope", checked: false }]) } })).toBe("not_sure")
  })
  it("says why", () => {
    const { reason } = check(def(present), { cells: { "form.signed": found(false, "not signed") } })
    expect(reason).toMatch(/signature of the applicant/)
    expect(reason).toMatch(/“not signed”/)
  })
})

describe("one id for a question about two papers", () => {
  const ask = (paper: string): Expr => ({ ask: { id: "s", documents: [paper], question: "Is it signed?" } })
  it("never uses the answer about one paper for the other", () => {
    expect(verdict({ and: [ask("form"), ask("slip")] }, { answers: [answer("s", "yes")] })).toBe("not_sure")
  })
  it("still uses it for the same paper asked twice", () => {
    expect(verdict({ and: [ask("form"), ask("form")] }, { answers: [answer("s", "yes")] })).toBe("pass")
  })
})
