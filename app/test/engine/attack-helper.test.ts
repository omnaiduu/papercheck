/** Attacks on the rule helper: wrong passes through signs, offered checks and copied numbers. */
import { describe, expect, it } from "vitest"
import { evaluate } from "@shared/engine"
import { borrowedNumbers, suggestChecks } from "@shared/helper"
import type { Example, ExtraAmount } from "@shared/helper-types"
import type { Expr, Field, Verdict, WorkflowDefinition } from "@shared/types"
import { parseCell } from "@shared/values"

const money = (name: string): Field => ({ name: `receipt.${name}`, type: "money", description: name })
const rule = (formula: Expr, fields: Field[] = [money("total")]): WorkflowDefinition => ({
  name: "Receipts", sentence: "The total is at most the limit",
  documents: [{ key: "receipt", label: "Receipt", description: "A shop receipt" }],
  fields, formula, actions: [],
})
const extra = (name: string, kind: ExtraAmount["kind"], label = name): ExtraAmount => ({
  field: { name: `receipt.${name}`, type: "money", description: name }, label, kind,
})
/** null is not printed. */
const paper = (testId: string, expected: Verdict, printed: Record<string, string | null>, extras: ExtraAmount[]): Example => ({
  testId, name: testId, expected, extras, today: "2026-12-30", matches: [], answers: [],
  readings: {
    cells: Object.fromEntries(Object.entries(printed).map(([k, v]) => [
      `receipt.${k}`, parseCell("money", v === null ? "missing" : "found", v),
    ])),
    tables: {}, missingDocuments: [],
  },
})

const SIMPLE = rule({ le: [{ field: "receipt.total" }, { const: 55_000 }] })

describe("an offered check", () => {
  it("is not loosened by a problem paper on which an amount is missing", () => {
    const extras = [extra("subtotal", "subtotal"), extra("tax", "tax")]
    const examples = [
      paper("a", "pass", { subtotal: "40,000", tax: "4,000", total: "44,000" }, extras),
      paper("b", "pass", { subtotal: "20,000", tax: "2,000", total: "22,000" }, extras),
      // Marked a problem because the tax is gone and the subtotal stands as the total
      paper("cut", "problem", { subtotal: "50,000", tax: null, total: "50,000" }, extras),
    ]
    const offered = suggestChecks(SIMPLE, examples)
    expect(offered).toHaveLength(1)
    expect(evaluate(offered[0]!.definition, examples[2]!).verdict).not.toBe("pass")
  })
})

describe("a number that only a label holds", () => {
  it("counts as read from the paper", () => {
    const examples = [paper("a", "pass", { total: "44,000" }, [extra("x", "other", "LIMIT 900000")])]
    const draft = rule({ le: [{ field: "receipt.total" }, { const: 900_000 }] })
    expect(borrowedNumbers(draft, examples, ["Make it safer"])).toEqual([900_000])
    expect(borrowedNumbers(draft, examples, ["at most 900,000"])).toEqual([])
  })
})

// Not fixed: the contract says that comparing and adding negative amounts is unchanged, and that "number" fields are not
// affected. `it.fails` keeps the two holes in sight: take it away when one is closed.
describe("a discount printed with a minus, where the rule does not say taken_off", () => {
  const run = (formula: Expr, fields: Field[], cells: Record<string, [("money" | "number"), string]>) =>
    evaluate(rule(formula, fields), {
      readings: {
        cells: Object.fromEntries(Object.entries(cells).map(([k, [type, v]]) => [`receipt.${k}`, parseCell(type, "found", v)])),
        tables: {}, missingDocuments: [],
      },
      matches: [], answers: [], today: "2026-12-30",
    }).verdict

  it.fails('"discount at most 1,000" does not pass for -5,000', () => {
    expect(run({ le: [{ field: "receipt.discount" }, { const: 1000 }] }, [money("discount")],
      { discount: ["money", "-5,000"] })).not.toBe("pass")
  })

  it.fails("a discount declared as a number is not added by sub", () => {
    const fields: Field[] = [money("subtotal"), money("total"), { name: "receipt.discount", type: "number", description: "discount" }]
    expect(run(
      { eq: [{ field: "receipt.total" }, { sub: [{ field: "receipt.subtotal" }, { field: "receipt.discount" }] }] },
      fields,
      { subtotal: ["money", "50,000"], discount: ["number", "-5,000"], total: ["money", "55,000"] },
    )).not.toBe("pass")
  })
})
