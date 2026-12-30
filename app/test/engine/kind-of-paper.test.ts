/** The rule itself can say what a paper of the right kind has on it. The chat recommends it in this form (`AGENT`). */
import { describe, expect, it } from "vitest"
import type { Expr, WorkflowDefinition } from "@shared/types"
import { validateDefinition } from "@shared/validate"
import { check, found, missing, unreadable } from "./helpers"

const number = { field: "bill.number" }
const bills = (sign: Expr): WorkflowDefinition => ({
  name: "Bills",
  sentence: "A bill of ours has a number that begins with INV-, and is at most 50,000.",
  documents: [{ key: "bill", label: "Bill", description: "A bill from us" }],
  fields: [
    { name: "bill.number", type: "text", description: "Invoice number" },
    { name: "bill.total", type: "money", description: "Total" },
  ],
  formula: { and: [sign, { le: [{ field: "bill.total" }, { const: 50000 }] }] },
  actions: [],
})
const sign: Expr = {
  and: [{ present: number }, { contains: [number, { const: "INV-" }] }],
}

describe("a paper of the wrong kind", () => {
  const def = bills(sign)
  it("is a rule that the app takes", () => {
    expect(validateDefinition(def).ok).toBe(true)
  })
  it.each([
    ["our bill", found("INV-1042"), 30000, "pass"],
    ["our bill over the limit", found("INV-1042"), 80000, "problem"],
    ["a quote without an invoice number", missing, 30000, "problem"],
    ["a quote whose own number was read", found("Q-12"), 30000, "problem"],
    ["our bill with a stain on the number", unreadable, 30000, "not_sure"],
  ])("%s", (_, cell, total, verdict) => {
    const got = check(def, { cells: { "bill.number": cell, "bill.total": total } })
    expect(got.verdict).toBe(verdict)
    if (cell === missing || cell === unreadable)
      expect(got.reason.toLowerCase()).toContain("invoice number")
  })
  it("needs only the number when no beginning is known", () => {
    const got = (cell: typeof missing) =>
      check(bills({ present: number }), { cells: { "bill.number": cell, "bill.total": 30000 } }).verdict
    expect([got(found("77")), got(missing), got(unreadable)]).toEqual(["pass", "problem", "not_sure"])
  })
})
