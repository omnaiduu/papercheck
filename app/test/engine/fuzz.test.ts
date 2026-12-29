/**
 * Thousands of made-up rules and papers. Hiding a value, a row or a match may make a sure answer unsure,
 * but it must never turn one sure answer into the other. The numbers come from a fixed seed, so a failure repeats.
 */
import { expect, it } from "vitest"
import { evaluate } from "@shared/engine"
import type { Cell, CompareOp, EvaluationInput, Expr, Field, MatchSet, ValueExpr, WorkflowDefinition } from "@shared/types"
import { validateDefinition } from "@shared/validate"
import { found, missing, unreadable, ambiguous } from "./helpers"

const SEED = 20261229
const RULES = 4000

/** mulberry32: small, and it does not fall into a short circle. */
function chance(seed: number) {
  let s = seed
  return () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const random = chance(SEED)
const upTo = (n: number) => Math.floor(random() * n)
const pick = <T>(list: readonly T[]): T => list[upTo(list.length)]!
const often = (share: number) => random() < share

const SINGLE = ["a.x", "a.y", "b.x"]
const TABLES = ["a.rows", "b.rows"]
const COLS = ["n", "m"]
const other = (table: string) => TABLES.find((t) => t !== table)!
type Row = string | null

function value(row: Row, depth: number): ValueExpr {
  const inner = () => value(row, depth - 1)
  const two = (): [ValueExpr, ValueExpr] => [inner(), inner()]
  const kinds: (() => ValueExpr)[] = [() => ({ const: upTo(4) }), () => ({ field: pick(SINGLE) })]
  if (row) kinds.push(() => ({ col: pick(COLS) }), () => ({ matched: { table: other(row), col: pick(COLS) } }))
  if (depth > 0) {
    const where = (table: string) => (often(0.5) ? { where: condition(table, depth - 1) } : {})
    kinds.push(
      () => ({ add: two() }), () => ({ sub: two() }), () => ({ mul: two() }), () => ({ div: two() }),
      () => ({ min: two() }), () => ({ max: two() }),
      () => { const table = pick(TABLES); return { sum: { table, col: pick(COLS), ...where(table) } } },
      () => { const table = pick(TABLES); return { count: { table, ...where(table) } } }
    )
  }
  return pick(kinds)()
}
function condition(row: Row, depth: number): Expr {
  const inner = () => condition(row, depth - 1)
  const ref = () => (row ? { col: pick(COLS) } : { field: pick(SINGLE) })
  const kinds: (() => Expr)[] = [
    () => ({ [pick<CompareOp>(["eq", "ne", "lt", "le", "gt", "ge"])]: [value(row, depth), value(row, depth)], ...(often(0.2) ? { allow: { abs: 1 } } : {}) }) as Expr,
    () => ({ present: ref() }), () => ({ missing: ref() }),
  ]
  if (row) kinds.push(() => ({ has_match: { table: other(row) } }))
  if (depth > 0) {
    const rows = () => { const table = pick(TABLES); return { table, check: condition(table, depth - 1) } }
    kinds.push(
      () => ({ and: [inner(), inner()] }), () => ({ or: [inner(), inner()] }), () => ({ not: inner() }),
      () => ({ if: [inner(), inner()] }), () => ({ every: rows() }), () => ({ some: rows() })
    )
  }
  return pick(kinds)()
}

const number = (name: string) => ({ name, type: "number" as const, description: `value ${name}` })
const fields: Field[] = [
  ...SINGLE.map(number),
  ...TABLES.map((name): Field => ({
    name, type: "table", description: "rows", itemColumn: "item",
    columns: [{ name: "item", type: "text", description: "item" }, ...COLS.map(number)],
  })),
]
const rule = (): WorkflowDefinition => ({
  name: "Made up", sentence: "Made up.", fields, formula: condition(null, 3), actions: [],
  documents: ["a", "b"].map((key) => ({ key, label: key, description: key })),
})

const cell = (): Cell => (often(0.15) ? missing : found(upTo(4)))
function papers(): EvaluationInput {
  const rows = (name: string) =>
    Array.from({ length: 1 + upTo(3) }, (_, i) => ({ item: found(`${name}${i}`), n: cell(), m: cell() }))
  const [a, b] = [rows("a"), rows("b")]
  const match = (from: string, mine: object[], to: string, theirs: object[]): MatchSet => ({
    from, to, pairs: mine.map((_, i) => ({ from: i, to: i < theirs.length ? [i] : [], sure: true })),
  })
  return {
    today: "2026-01-01", answers: [],
    matches: [match("a.rows", a, "b.rows", b), match("b.rows", b, "a.rows", a)],
    readings: {
      missingDocuments: [],
      cells: Object.fromEntries(SINGLE.map((name) => [name, cell()])),
      tables: { "a.rows": { rows: a, complete: true }, "b.rows": { rows: b, complete: true } },
    },
  }
}
/** The same papers, read worse. */
function blurred(input: EvaluationInput): EvaluationInput {
  const copy = structuredClone(input)
  const { cells, tables } = copy.readings
  for (const name of SINGLE) if (often(0.3)) cells[name] = pick([unreadable, ambiguous])
  for (const [name, table] of Object.entries(tables)) {
    for (const r of table.rows) for (const col of COLS) if (often(0.2)) r[col] = unreadable
    if (often(0.15)) table.complete = false
    // The last rows were on a part of the page that nobody could see
    if (!table.complete && often(0.5)) {
      table.rows.pop()
      const gone = table.rows.length
      for (const m of copy.matches) {
        if (m.from === name) m.pairs = m.pairs.filter((p) => p.from !== gone)
        if (m.to === name) for (const p of m.pairs) p.to = p.to.filter((r) => r !== gone)
      }
    }
  }
  for (const m of copy.matches) for (const p of m.pairs) if (often(0.1)) p.sure = false
  return copy
}

it("never gives another sure answer when less can be read", () => {
  const count = { pass: 0, problem: 0, not_sure: 0 }
  const wrong: unknown[] = []
  for (let made = 0; made < RULES; ) {
    const def = rule()
    if (!validateDefinition(def).ok) continue
    made++
    const full = papers()
    const { verdict } = evaluate(def, blurred(full))
    count[verdict]++
    const right = evaluate(def, full).verdict
    if (verdict !== "not_sure" && verdict !== right) wrong.push({ verdict, right, formula: JSON.stringify(def.formula) })
  }
  expect(wrong.slice(0, 3)).toEqual([])
  // Otherwise this test would prove nothing
  for (const n of Object.values(count)) expect(n).toBeGreaterThan(RULES / 20)
}, 60_000)
