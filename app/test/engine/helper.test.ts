/** Numbers that a rule may not take from the papers. */
import { describe, expect, it } from "vitest"
import { borrowedNumbers } from "@shared/helper"
import type { Example } from "@shared/helper-types"
import type { Cell, Expr, Verdict, WorkflowDefinition } from "@shared/types"

const TOTAL = { name: "receipt.total", type: "money", description: "Total to pay" } as const

const rule = (formula: Expr): WorkflowDefinition => ({
  name: "Receipts", sentence: "The total is at most the limit",
  documents: [{ key: "receipt", label: "Receipt", description: "A shop receipt" }],
  fields: [TOTAL], formula, actions: [],
})
const atMost = (n: number): Expr => ({ le: [{ field: "receipt.total" }, { const: n }] })
const SIMPLE = rule(atMost(55_000))

const cell = (v: number): Cell => ({ status: "found", value: v, source: v.toLocaleString("en-US") })
const paper = (testId: string, expected: Verdict, amounts: Record<string, number>): Example => ({
  testId, name: testId, expected, today: "2026-12-30", matches: [], answers: [],
  readings: {
    cells: Object.fromEntries(Object.entries(amounts).map(([k, v]) => [`receipt.${k}`, cell(v)])),
    tables: {},
    missingDocuments: [],
  },
})

describe("borrowed numbers", () => {
  const examples = [paper("a", "pass", { subtotal: 50_000, tax: 5_000, total: 55_000 })]
  const def = rule({ and: [atMost(55_000), { eq: [{ field: "receipt.total" }, { const: 5_000 }], allow: { abs: 50_000, pct: 1 } }, atMost(100)] })

  it("names numbers read from a paper that the person never typed", () => {
    expect(borrowedNumbers(def, examples, ["at most the usual"])).toEqual([55_000, 5_000, 50_000])
    expect(borrowedNumbers(rule(atMost(54_000)), examples, [])).toEqual([])
  })

  it("counts every way of writing a number as typed", () => {
    for (const text of ["55.000", "55,000", "55 000", "55k", "55 thousand", "Rp 55000."])
      expect(borrowedNumbers(SIMPLE, examples, [text]), text).toEqual([])
    expect(borrowedNumbers(SIMPLE, examples, ["5.500", "550000"])).toEqual([55_000])
  })
})
