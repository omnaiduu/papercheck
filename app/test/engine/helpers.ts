/** Builders shared by the engine tests. No expectations about behaviour except `check`, which holds what is true of every answer. */
import { expect } from "vitest"
import { evaluate } from "@shared/engine"
import type {
  AskAnswer, Cell, Evaluation, Expr, Field, MatchSet, Readings, TableReading, ValueExpr, Verdict, WorkflowDefinition,
} from "@shared/types"

type Plain = string | number | boolean
export const found = (value: Plain, source = String(value)): Cell => ({ status: "found", value, source })
export const missing: Cell = { status: "missing", value: null, source: null }
export const unreadable: Cell = { status: "unreadable", value: null, source: null }
export const ambiguous: Cell = { status: "ambiguous", value: null, source: "03/04/2026" }

/** Plain values become found cells; cells are kept. */
export const row = (r: Record<string, Plain | Cell>): Record<string, Cell> =>
  Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === "object" ? v : found(v)]))
export const table = (rows: Record<string, Plain | Cell>[], complete = true): TableReading => ({ rows: rows.map(row), complete })

export interface Papers {
  cells?: Record<string, Plain | Cell>
  tables?: Record<string, TableReading>
  notSent?: string[]
  matches?: MatchSet[]
  answers?: AskAnswer[]
  today?: string
}
export const readingsOf = (p: Papers): Readings => ({
  cells: row(p.cells ?? {}),
  tables: p.tables ?? {},
  missingDocuments: p.notSent ?? [],
})
export const answer = (id: string, a: AskAnswer["answer"]): AskAnswer => ({ id, answer: a, reason: "Clause 7 covers this.", evidence: "Clause 7" })
/** One entry per row of `from`: the rows of `to` with the same item. [] = nothing found. "?" = the match is not certain. */
export const match = (from: string, to: string, rows: (number[] | { unsure: number[] })[]): MatchSet => ({
  from, to,
  pairs: rows.map((r, i) => (Array.isArray(r) ? { from: i, to: r, sure: true } : { from: i, to: r.unsure, sure: false })),
})

/** Runs the engine and checks what must hold for every answer, then returns it. */
export function check(def: WorkflowDefinition, p: Papers): Evaluation {
  const got = evaluate(def, { readings: readingsOf(p), matches: p.matches ?? [], answers: p.answers ?? [], today: p.today ?? "2026-06-15" })
  expect(got.reason.trim(), "the reason is never empty").not.toBe("")
  if (got.verdict !== "pass") {
    const main = got.findings.filter((f) => f.text === got.reason).map((f) => f.verdict)
    expect(main, "the reason is the text of a finding with the same verdict").toContain(got.verdict)
  }
  if (got.verdict !== "problem") {
    expect(got.findings.filter((f) => f.verdict === "problem"), "no problem finding unless the verdict is problem").toEqual([])
  }
  for (const text of [got.reason, ...got.findings.map((f) => f.text)]) expectPlain(text, def)
  return got
}

/** A sentence for people: no JSON, no internal names, no leaked blanks. */
export function expectPlain(text: string, def: WorkflowDefinition) {
  expect(text).not.toMatch(/[{}]|\bundefined\b|\bNaN\b|\bnull\b|\[object/)
  for (const f of def.fields) expect(text, "uses the description, not the internal name").not.toContain(f.name)
}

/** The printed number appears as a whole number, with or without grouping. */
export const expectNumber = (text: string, n: number) =>
  expect(text.replace(/(\d),(?=\d)/g, "$1").match(/\d+(\.\d+)?/g)?.map(Number) ?? [], `"${text}" mentions ${n}`).toContain(n)

// ------------------------------------------------------------------ a small workflow for single operations
export const FIELDS: Field[] = [
  { name: "form.asked", type: "number", description: "days asked for" },
  { name: "form.allowed", type: "number", description: "days still available" },
  { name: "form.price", type: "money", description: "agreed price" },
  { name: "form.city", type: "text", description: "home city" },
  { name: "form.office", type: "text", description: "office city" },
  { name: "form.from", type: "date", description: "first day away" },
  { name: "form.until", type: "date", description: "last day away" },
  { name: "form.signed", type: "boolean", description: "signature of the applicant" },
  {
    name: "form.lines", type: "table", description: "list of things", itemColumn: "item",
    columns: [
      { name: "item", type: "text", description: "thing" },
      { name: "qty", type: "number", description: "quantity asked" },
      { name: "cost", type: "money", description: "cost of the line" },
      { name: "checked", type: "boolean", description: "tick mark" },
    ],
  },
  { name: "slip.weight", type: "number", description: "weight on the slip" },
  {
    name: "slip.lines", type: "table", description: "things received", itemColumn: "item",
    columns: [
      { name: "item", type: "text", description: "received thing" },
      { name: "qty", type: "number", description: "quantity received" },
    ],
  },
]
export const def = (formula: Expr, over: Partial<WorkflowDefinition> = {}): WorkflowDefinition => ({
  name: "Small check",
  sentence: "The papers must agree.",
  documents: [
    { key: "form", label: "Request form", description: "A form filled in by a person" },
    { key: "slip", label: "Weighing slip", description: "A slip printed by a scale" },
  ],
  fields: FIELDS, formula, actions: [], ...over,
})
export const f = (field: string): ValueExpr => ({ field: `form.${field}` })
export const c = (v: string | number | boolean | string[]): ValueExpr => ({ const: v })
export const verdict = (formula: Expr, p: Papers): Verdict => check(def(formula), p).verdict
