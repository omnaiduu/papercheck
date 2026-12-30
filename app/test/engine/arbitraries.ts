/** Made-up rules and papers for the property tests, and `holds`, which runs a property and prints a failing case. */
import * as fc from "fast-check"
import { explain } from "@shared/explain"
import type {
  AskAnswer, Cell, CompareOp, EvaluationInput, Expr, Field, MatchSet, TableReading, ValueExpr, WorkflowDefinition,
} from "@shared/types"
import { validateDefinition } from "@shared/validate"
import { ambiguous, found, missing, unreadable } from "./helpers"

/** Fixed, so a failure repeats. `SEED=1 npx vitest run properties` tries other cases. */
const SEED = Number(process.env.SEED ?? 20261229)

/** Fails with the smallest case that fast-check could find, written out in full. */
export async function holds<T>(cases: fc.Arbitrary<T>, test: (x: T) => void | Promise<void>, numRuns: number) {
  await fc.assert(fc.property(cases, test), { seed: SEED, numRuns, noDefaultPlugins: true, plugins: [() => ({ onAllRunsComplete: report })] })
}
function report<T>(run: fc.RunDetails<[T]>) {
  if (!run.failed) return
  const why = run.errorInstance instanceof Error ? run.errorInstance.message : "too many cases were skipped"
  const lines = Object.entries(run.counterexample?.[0] ?? {}).map(([k, v]) => `  ${k}: ${typeof v === "string" ? v : fc.stringify(v)}`)
  throw new Error(
    [`${why}\n`, `Smallest failing case, found after ${run.numRuns} tries (seed ${run.seed}):`, ...lines].join("\n"),
    { cause: run.errorInstance }
  )
}

// ---------------------------------------------------------------- rules
const NUMBERS = ["a.x", "a.y", "b.x"]
const DATES = ["a.from", "b.until"]
const TEXTS = ["a.city", "b.town"]
export const TABLES = ["a.rows", "b.rows"] as const
const other = (table: string) => TABLES.find((t) => t !== table)!
type Row = (typeof TABLES)[number] | null

const words: Record<string, string> = {
  "a.x": "days asked", "a.y": "days left", "b.x": "weight", "a.from": "first day", "b.until": "last day",
  "a.city": "home city", "b.town": "work town", "a.signed": "signature", "a.rows": "things sent", "b.rows": "things received",
}
const single = (type: "number" | "date" | "text" | "boolean") => (name: string): Field => ({ name, type, description: words[name]! })
export const FIELDS: Field[] = [
  ...NUMBERS.map(single("number")), ...DATES.map(single("date")), ...TEXTS.map(single("text")), single("boolean")("a.signed"),
  ...TABLES.map((name): Field => ({
    name, type: "table", description: words[name]!, itemColumn: "item",
    columns: [
      { name: "item", type: "text", description: "thing" },
      { name: "n", type: "number", description: "amount" },
      { name: "m", type: "number", description: "size" },
    ],
  })),
]
export const ruleOf = (formula: Expr): WorkflowDefinition => ({
  name: "Made up", sentence: "Made up.", fields: FIELDS, formula, actions: [],
  documents: [
    { key: "a", label: "Request", description: "a request" },
    { key: "b", label: "Slip", description: "a slip" },
  ],
})

export const COMPARE: CompareOp[] = ["eq", "ne", "lt", "le", "gt", "ge"]
export const compared = (op: CompareOp, sides: [ValueExpr, ValueExpr], abs = 0) =>
  ({ [op]: sides, ...(abs ? { allow: { abs } } : {}) }) as Expr
const ASKS = [
  { id: "new", documents: ["a"], question: "Is it new?" },
  { id: "fine", documents: ["a", "b"], question: "Is it fine?" },
]

/** Building a rule for each row and depth once is enough: they are only descriptions of what to make. */
function once<T>(make: (row: Row, depth: number) => T) {
  const made = new Map<string, T>()
  return (row: Row, depth: number): T => {
    const key = `${row} ${depth}`
    if (!made.has(key)) made.set(key, make(row, depth))
    return made.get(key)!
  }
}
/** A number, in the row of a table or outside. */
export const value = once((row, depth): fc.Arbitrary<ValueExpr> => {
  const col = fc.constantFrom("n", "m")
  const kinds: fc.Arbitrary<ValueExpr>[] = [
    fc.nat(3).map((n) => ({ const: n })),
    fc.constantFrom(...NUMBERS).map((field) => ({ field })),
  ]
  if (row) kinds.push(col.map((c) => ({ col: c })), col.map((c) => ({ matched: { table: other(row), col: c } })))
  // taken_off holds only an amount from the papers
  kinds.push(fc.constantFrom(...NUMBERS).map((field) => ({ taken_off: { field } })))
  if (row) kinds.push(col.map((c) => ({ taken_off: { col: c } })))
  if (depth > 0) {
    const two = fc.tuple(value(row, depth - 1), value(row, depth - 1))
    const from = fc.constantFrom(...TABLES).chain((table) =>
      fc.record({ table: fc.constant(table), where: condition(table, depth - 1) }, { requiredKeys: ["table"] }))
    const dates = fc.constantFrom<ValueExpr>({ today: true }, { const: "2026-01-03" }, ...DATES.map((field) => ({ field })))
    kinds.push(
      two.map((add) => ({ add })), two.map((sub) => ({ sub })), two.map((mul) => ({ mul })), two.map((div) => ({ div })),
      two.map((min) => ({ min })), two.map((max) => ({ max })), fc.tuple(dates, dates).map((days) => ({ days })),
      fc.tuple(from, col).map(([f, c]) => ({ sum: { ...f, col: c } })), from.map((count) => ({ count })),
      fc.tuple(from, col).map(([f, c]) => ({ taken_off: { sum: { ...f, col: c } } }))
    )
  }
  return fc.oneof(...kinds)
})
export const condition = once((row, depth): fc.Arbitrary<Expr> => {
  const ref = row
    ? fc.constantFrom("item", "n", "m").map((col) => ({ col }))
    : fc.constantFrom(...NUMBERS, ...DATES, ...TEXTS).map((field) => ({ field }))
  const text = fc.constantFrom<ValueExpr>(...TEXTS.map((field) => ({ field })), ...(row ? [{ col: "item" }] : []))
  const numbers = fc.tuple(value(row, depth), value(row, depth))
  const comparing = fc.tuple(fc.constantFrom(...COMPARE), numbers, fc.constantFrom(0, 0, 0, 1)).map(([op, sides, abs]) => compared(op, sides, abs))
  const kinds: fc.Arbitrary<Expr>[] = [
    comparing, comparing, comparing,
    ref.map((present) => ({ present })), ref.map((r) => ({ missing: r })),
    fc.constant({ is_true: { field: "a.signed" } }),
    fc.constantFrom(...ASKS).map((ask) => ({ ask })),
    text.map((v) => ({ in: [v, { const: ["Pune", "Thing A"] }] })),
    fc.tuple(text, fc.constantFrom("pu", "a")).map(([v, part]) => ({ contains: [v, { const: part }] })),
    fc.tuple(fc.constantFrom("eq", "ne"), text, text).map(([op, a, b]) => compared(op, [a, b])),
  ]
  // Matching rows is where most can go wrong, so it comes up often
  if (row) {
    const paired = fc.constant({ has_match: { table: other(row) } })
    const joined = fc.tuple(fc.constantFrom(...COMPARE), fc.constantFrom("n", "m"), fc.nat(6))
      .map(([op, col, n]) => compared(op, [{ matched: { table: other(row), col } }, { const: n }]))
    kinds.push(paired, paired, paired, joined, joined, joined)
  }
  if (depth > 0) {
    const inner = condition(row, depth - 1)
    const two = fc.tuple(inner, inner)
    const rows = fc.constantFrom(...TABLES).chain((table) => fc.record({ table: fc.constant(table), check: condition(table, depth - 1) }))
    const nested: fc.Arbitrary<Expr>[] = [
      two.map((and) => ({ and })), two.map((or) => ({ or })), inner.map((not) => ({ not })),
      two.map((pair) => ({ if: pair })), rows.map((every) => ({ every })), rows.map((some) => ({ some })),
    ]
    kinds.push(...nested, ...nested)
  }
  return fc.oneof(...kinds)
})
/** Rules that a person could save. The few that look at no paper at all are left out. */
export const formula = (depth: number) => condition(null, depth).filter((e) => validateDefinition(ruleOf(e)).ok)

// ---------------------------------------------------------------- papers
/** The same papers twice: `full` as they are, and `seen` with some of it hidden. */
export interface Pair { full: EvaluationInput; seen: EvaluationInput }
type Side = keyof Pair
type Two = Record<Side, Cell>

const both = (value: fc.Arbitrary<string | number | boolean>, unit: fc.Arbitrary<string> = fc.constant("")): fc.Arbitrary<Two> =>
  fc.tuple(value, unit, fc.nat(9), fc.constantFrom(null, null, null, null, unreadable, ambiguous)).map(([v, u, there, hidden]) => {
    const full = there === 9 ? missing : found(v, `${v}${u}`)
    // An unclear value keeps what was printed, so two rows that are the same on paper do not start to look different
    const doubtful = hidden === ambiguous && full.source ? { ...ambiguous, source: full.source } : hidden
    return { full, seen: doubtful ?? full }
  })
const number = both(fc.nat(3), fc.constantFrom("", "", "", "", "", "", " kg", " g"))
const date = both(fc.nat(4).map((n) => `2026-01-0${n + 1}`))
const town = both(fc.constantFrom("Pune", "pune ", "Goa"))
// No units in a table: "2" and "2 kg" count as the same row, but no longer once one of them cannot be read
const count = both(fc.nat(3))
const rows = fc.record({
  rows: fc.array(fc.record({ item: both(fc.constantFrom("Thing A", "Thing B", "Thing C")), n: count, m: count }), { maxLength: 3 }),
  hidden: fc.constantFrom("nothing", "nothing", "maybe a row", "the last row", "the last row"),
})

export const papers: fc.Arbitrary<Pair> = fc.record({
  cells: fc.record({
    "a.x": number, "a.y": number, "b.x": number, "a.from": date, "b.until": date,
    "a.city": town, "b.town": town, "a.signed": both(fc.boolean()),
  }),
  a: rows, b: rows,
  /** For each row of b the row of a with the same thing, if there is one. */
  same: fc.tuple(...[0, 1, 2].map(() => fc.option(fc.nat(1)))),
  unsure: fc.array(fc.nat(9).map((n) => n === 9), { minLength: 6, maxLength: 6 }),
  answers: fc.tuple(...ASKS.map(({ id }) =>
    fc.tuple(fc.constantFrom("yes", "no", "not_sure"), fc.nat(4)).map(([answer, n]) => ({ id, answer, hidden: n === 4 })))),
}).map(({ cells, a, b, same, unsure, answers }) => {
  const make = (side: Side): EvaluationInput => {
    const table = (t: typeof a): TableReading => {
      const gone = side === "seen" && t.hidden === "the last row" ? 1 : 0
      return {
        rows: t.rows.slice(0, t.rows.length - gone).map((r) => ({ item: r.item[side], n: r.n[side], m: r.m[side] })),
        complete: side === "full" || t.hidden === "nothing",
      }
    }
    const [sent, got] = [table(a), table(b)]
    const sure = (i: number) => side === "full" || !unsure[i]
    const named = (t: TableReading, i: number) => t.rows[i]?.item?.status === "found"
    // A name that cannot be read cannot be matched, and a match that is not sure may well be the wrong one
    const pairsOf = (mine: TableReading, theirs: TableReading, to: (row: number) => number[], offset: number): MatchSet["pairs"] =>
      mine.rows.map((_, from) => {
        const right = to(from)
        const seenTo = named(mine, from) ? right.filter((r) => named(theirs, r)) : []
        if (!sure(from + offset)) return { from, to: right.length ? [] : [0], sure: false }
        return { from, to: seenTo, sure: true }
      })
    const ofB = (j: number) => same.slice(j, j + 1).flatMap((i) => (i !== null && i < sent.rows.length ? [i] : []))
    return {
      today: "2026-01-02",
      readings: {
        missingDocuments: [], tables: { "a.rows": sent, "b.rows": got },
        cells: Object.fromEntries(Object.entries(cells).map(([name, two]) => [name, two[side]])),
      },
      matches: [
        { from: "a.rows", to: "b.rows", pairs: pairsOf(sent, got, (i) => got.rows.flatMap((_, j) => (ofB(j).includes(i) ? [j] : [])), 0) },
        { from: "b.rows", to: "a.rows", pairs: pairsOf(got, sent, ofB, 3) },
      ],
      answers: answers.map(({ id, answer, hidden }): AskAnswer =>
        ({ id, answer: side === "seen" && hidden ? "not_sure" : answer, reason: "It says so.", evidence: "" })),
    }
  }
  return { full: make("full"), seen: make("seen") }
})

/** Shown with a failing case, so that nobody has to read JSON first. */
export const inWords = (e: Expr) => explain(ruleOf(e)).slice(0, -1).join(" ")
