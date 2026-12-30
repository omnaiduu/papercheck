/**
 * The rule helper: finds sums that hold on a person's example papers and tries rules on them.
 * Code only, no network, so the browser and the Worker run the same thing. It decides nothing by
 * itself: every answer comes from the engine.
 */
import { documentOf, list, lower } from "./derive"
import { evaluate } from "./engine"
import type { AmountKind, Example } from "./helper-types"
import type {
  Cell,
  Expr,
  Field,
  Readings,
  ScalarField,
  ValueExpr,
  Verdict,
  WorkflowDefinition,
} from "./types"
import { validateDefinition } from "./validate"

export interface Suggestion {
  id: string
  /** In plain words: "Subtotal plus tax equals the total". */
  sentence: string
  /** The whole rule with the check added. */
  definition: WorkflowDefinition
  /** testIds */
  fits: string[]
  misfits: string[]
}
export interface Tried {
  testId: string
  verdict: Verdict
  expected: Verdict
  agrees: boolean
}
/** Wrong copies made from the examples; a good rule lets none of them pass. */
export interface BrokenCopy {
  testId: string
  /** "the subtotal 53,000 as the total" */
  what: string
  before: Verdict
  after: Verdict
}

const MOST_SUGGESTIONS = 3
const MOST_NEAR_MISSES = 2
/** An "if" is written for every way these can be printed or not, so there cannot be many. */
const MOST_OPTIONAL = 4
/** A sum seen on one paper only may be chance. */
const FEWEST_FITS = 2

const verdictOf = (def: WorkflowDefinition, example: Example): Verdict =>
  evaluate(def, example).verdict

export const tryRule = (
  def: WorkflowDefinition,
  examples: Example[]
): Tried[] =>
  examples.map((example) => {
    const verdict = verdictOf(def, example)
    const { testId, expected } = example
    return { testId, verdict, expected, agrees: verdict === expected }
  })

export const loosened = (
  before: WorkflowDefinition,
  after: WorkflowDefinition,
  examples: Example[]
): string[] =>
  examples
    .filter(
      (x) =>
        x.expected === "problem" &&
        verdictOf(after, x) === "pass" &&
        verdictOf(before, x) !== "pass"
    )
    .map((x) => x.testId)

// ---------------------------------------------------------------- which amount is which
export interface Amount {
  name: string
  kind: AmountKind
  /** Undefined for a field of the rule itself. */
  extra?: ScalarField
}

/** What a field of the rule is, from its name and description. The first that fits wins. */
const KINDS: [RegExp, AmountKind][] = [
  [
    /sub ?-?total|before (tax|vat)|(excl\w*|without|net of) (the )?(tax|vat)/,
    "subtotal",
  ],
  [/tax[ -]?free|non[ -]?tax|exempt/, "other"],
  [/(incl\w*|after|with) (the )?(tax|vat|discount|service)/, "total"],
  [/discount|saving|rebate/, "discount"],
  [/service/, "service"],
  [/\b(tax|vat|gst|pb1)\b/, "tax"],
  [/\btotal\b|to pay|amount due|balance due/, "total"],
]
const kindFromWords = (field: ScalarField): AmountKind => {
  const words = `${field.name.split(".")[1]} ${field.description}`
    .replaceAll("_", " ")
    .toLowerCase()
  return KINDS.find(([pattern]) => pattern.test(words))?.[1] ?? "other"
}

/** Every printed amount that is known: the rule's own money fields and the extra ones. */
export function amounts(
  def: WorkflowDefinition,
  examples: Example[]
): Amount[] {
  const extras = new Map(
    examples.flatMap((x) => x.extras).map((e) => [e.field.name, e])
  )
  const own = def.fields.flatMap((f): Amount[] =>
    f.type === "money"
      ? [{ name: f.name, kind: extras.get(f.name)?.kind ?? kindFromWords(f) }]
      : []
  )
  const taken = new Set(def.fields.map((f) => f.name))
  const more = [...extras.values()].flatMap(({ field, kind }): Amount[] =>
    taken.has(field.name) || (field.type !== "money" && field.type !== "number")
      ? []
      : [{ name: field.name, kind, extra: field }]
  )
  return [...own, ...more]
}

const numberIn = (cell?: Cell) =>
  cell?.status === "found" && typeof cell.value === "number" ? cell.value : null
const printed = (example: Example, name: string) =>
  numberIn(example.readings.cells[name]) !== null

/**
 * Only a good paper shows that a line may be left out. On a problem paper a missing line may be the problem:
 * cut off, or torn.
 */
const notAlwaysPrinted = (examples: Example[]) => (a: Amount) =>
  examples.some(
    (x) =>
      x.expected === "pass" && x.readings.cells[a.name]?.status === "missing"
  )

// ---------------------------------------------------------------- suggestions
/** The amount or the item column on one side that a sum starts from. */
type Start = { field: Amount } | { table: string; col: string }
interface Candidate {
  /** 0: subtotal and extras make the total. 1: items make the subtotal. 2: items and extras make the total. */
  form: 0 | 1 | 2
  start: Start
  terms: Amount[]
  end: Amount
}

const refOf = (start: Start) =>
  "field" in start ? start.field.name : `sum:${start.table}.${start.col}`

/** Money columns of tables that list things bought, not discounts, taxes or payments. */
const itemColumns = (def: WorkflowDefinition, paper: string) =>
  def.fields.flatMap((f) =>
    f.type === "table" &&
    documentOf(f.name) === paper &&
    !/discount|saving|\btax|payment/i.test(`${f.name} ${f.description}`)
      ? f.columns
          .filter((c) => c.type === "money")
          .map((c) => ({ table: f.name, col: c.name }))
      : []
  )

const subsets = <T>(all: T[]): T[][] =>
  all.reduce<T[][]>(
    (sets, one) => [...sets, ...sets.map((set) => [...set, one])],
    [[]]
  )

/** The short, fixed list of sums. */
function candidates(def: WorkflowDefinition, examples: Example[]): Candidate[] {
  const known = amounts(def, examples).filter((a) =>
    examples.some((x) => printed(x, a.name))
  )
  return def.documents.flatMap(({ key }) => {
    const here = known.filter((a) => documentOf(a.name) === key)
    const of = (...kinds: AmountKind[]) =>
      here.filter((a) => kinds.includes(a.kind))
    const added = of("tax", "service", "discount").slice(0, MOST_OPTIONAL - 1)
    const found: Candidate[] = []
    for (const end of of("total"))
      for (const sub of of("subtotal"))
        for (const terms of subsets(added))
          if (terms.length)
            found.push({ form: 0, start: { field: sub }, terms, end })
    for (const items of itemColumns(def, key)) {
      for (const sub of of("subtotal"))
        found.push({ form: 1, start: items, terms: [], end: sub })
      for (const end of of("total"))
        for (const terms of subsets(added.filter((a) => a.kind !== "service")))
          found.push({ form: 2, start: items, terms, end })
    }
    return found
  })
}

/** The sum without any "if": these terms are printed, the others are not. */
function equation(start: Start, terms: Amount[], end: Amount): Expr {
  const from: ValueExpr =
    "field" in start ? { field: start.field.name } : { sum: start }
  const plus = terms.filter((t) => t.kind !== "discount")
  let left: ValueExpr = plus.length
    ? { add: [from, ...plus.map((t) => ({ field: t.name }))] }
    : from
  for (const t of terms.filter((t) => t.kind === "discount"))
    left = { sub: [left, { taken_off: { field: t.name } }] }
  return { eq: [left, { field: end.name }] }
}

/**
 * An amount that is printed on every paper must be there, so that a paper cut off above it is "not sure".
 * One that some papers lack counts only when printed: one "if" for each way they can be there.
 */
function sumCheck(c: Candidate, optional: (a: Amount) => boolean): Expr {
  const sometimes = c.terms.filter(optional)
  // The subtotal is an end of the sum, not a term, and can be left unprinted too
  const gate = [c.start, { field: c.end }].flatMap((s) =>
    "field" in s && s.field.kind === "subtotal" && optional(s.field)
      ? [{ present: { field: s.field.name } }]
      : []
  )
  const parts = subsets(sometimes).map((there): Expr => {
    const conditions: Expr[] = [
      ...gate,
      ...sometimes.map((t): Expr => {
        const ref = { field: t.name }
        return there.includes(t) ? { present: ref } : { missing: ref }
      }),
    ]
    const sum = equation(
      c.start,
      c.terms.filter((t) => !optional(t) || there.includes(t)),
      c.end
    )
    if (!conditions.length) return sum
    const when = conditions.length > 1 ? { and: conditions } : conditions[0]!
    return { if: [when, sum] }
  })
  return parts.length > 1 ? { and: parts.reverse() } : parts[0]!
}

const WORDS: Partial<Record<AmountKind, string>> = {
  tax: "tax",
  service: "service charge",
  discount: "discount",
}

function inWords(
  def: WorkflowDefinition,
  c: Candidate,
  optional: (a: Amount) => boolean,
  examples: Example[],
  /** Without what a paper must print. */
  short = false
): string {
  const label = (a: Amount) =>
    lower(
      examples.flatMap((x) => x.extras).find((e) => e.field.name === a.name)
        ?.label ?? def.fields.find((f) => f.name === a.name)!.description
    )
  // Two taxes need their own names
  const term = (a: Amount) =>
    c.terms.filter((t) => t.kind === a.kind).length > 1
      ? label(a)
      : WORDS[a.kind]!
  const sides = c.terms.map(
    (t) => `${t.kind === "discount" ? "minus" : "plus"} ${term(t)}`
  )
  const end = c.end.kind === "subtotal" ? "the subtotal" : "the total"
  let text =
    "field" in c.start
      ? `Subtotal ${sides.join(", ")}${sides.length > 1 ? "," : ""} equals ${end}`
      : sides.length
        ? `The items, ${sides.join(", ")}, add up to ${end}`
        : `The items add up to ${end}`
  if (def.documents.length > 1) {
    const paper = def.documents.find((d) => d.key === documentOf(c.end.name))!
    text += ` on the ${lower(paper.label)}`
  }
  const added = [
    ...("field" in c.start ? [c.start.field] : []),
    ...(c.end.kind === "subtotal" ? [c.end] : []),
    ...c.terms,
  ]
  const name = (a: Amount) => (a.kind === "subtotal" ? "subtotal" : term(a))
  const rarely = added.filter(optional).map(name)
  if (short) return text
  if (rarely.length) text += ` (${list(rarely)} only when printed)`
  const needed = added.filter((a) => !optional(a)).map(name)
  if (!needed.length) return text
  const paper = def.documents.find((d) => d.key === documentOf(c.end.name))!
  return `${text}. A ${lower(paper.label)} without ${list(needed, "or")} will be “not sure”`
}

/** The sums the rule already has, as the names that each one ties together. Not those inside "or" or "not". */
function tiedByRule(e: Expr): string[][] {
  if ("and" in e) return e.and.flatMap(tiedByRule)
  if ("if" in e) return tiedByRule(e.if[1])
  if (!("eq" in e)) return []
  const refs: string[] = []
  const see = (v: unknown) => {
    if (typeof v !== "object" || v === null) return
    const node = v as { field?: string; sum?: { table: string; col: string } }
    if (typeof node.field === "string") refs.push(node.field)
    else if (node.sum) refs.push(`sum:${node.sum.table}.${node.sum.col}`)
    else Object.values(v).forEach(see)
  }
  see(e.eq)
  return [refs]
}

/** Whether these sums already lead from one amount to the other. */
function connected(sums: string[][], from: string, to: string): boolean {
  const reached = new Set([from])
  for (let grew = true; grew;) {
    grew = false
    for (const sum of sums)
      if (sum.some((r) => reached.has(r)))
        for (const r of sum)
          if (!reached.has(r)) {
            reached.add(r)
            grew = true
          }
  }
  return reached.has(to)
}

/** The rule with one more thing that must hold, and the fields that thing reads. */
function withCheck(
  def: WorkflowDefinition,
  check: Expr,
  said: string,
  extras: Amount[]
): WorkflowDefinition | null {
  const more: Field[] = extras.flatMap((a) => (a.extra ? [a.extra] : []))
  const checked = validateDefinition({
    ...def,
    sentence: `${def.sentence.trim().replace(/([^.!?])$/, "$1.")} ${said}.`,
    fields: [...def.fields, ...more],
    formula: { and: [def.formula, check] },
  })
  return checked.ok ? checked.definition : null
}

export function suggestChecks(
  def: WorkflowDefinition,
  examples: Example[]
): Suggestion[] {
  const good = examples.filter((x) => x.expected === "pass")
  const passing = good.filter((x) => verdictOf(def, x) === "pass")
  const missing = notAlwaysPrinted(examples)

  const offers = candidates(def, examples).flatMap((c) => {
    const ends = [c.end, ...("field" in c.start ? [c.start.field] : [])]
    const check = sumCheck(c, missing)
    const said = inWords(def, c, missing, examples)
    const definition = withCheck(def, check, said, [...ends, ...c.terms])
    if (!definition) return []
    // Never one that makes a good paper worse
    if (passing.some((x) => verdictOf(definition, x) !== "pass")) return []

    const alone = { ...definition, formula: check }
    const fits: Example[] = []
    const misfits: string[] = []
    for (const x of examples) {
      if (verdictOf(alone, x) !== "pass") misfits.push(x.testId)
      // Without these two nothing was added up, so the paper says nothing about the sum
      else if (ends.every((a) => printed(x, a.name))) fits.push(x)
    }
    const goodFits = fits.filter((x) => x.expected === "pass")
    // Each added amount must have been seen in a sum that came out right
    if (
      goodFits.length < FEWEST_FITS ||
      !c.terms.every((t) => goodFits.some((x) => printed(x, t.name)))
    )
      return []
    const suggestion: Suggestion = {
      id: `sum:${[refOf(c.start), ...c.terms.map((t) => t.name), c.end.name].join(" ")}`,
      sentence: said,
      definition,
      fits: fits.map((x) => x.testId),
      misfits,
    }
    return [{ c, suggestion, weight: goodFits.length }]
  })

  // The most papers first, then the simplest
  offers.sort(
    (a, b) => b.weight - a.weight || a.c.terms.length - b.c.terms.length
  )
  const sums = tiedByRule(def.formula)
  const chosen: typeof offers = []
  // Form by form, so that "items make the total" is left out when the two smaller sums already say it
  for (const form of [0, 1, 2])
    for (const offer of offers.filter((o) => o.c.form === form)) {
      const { start, end } = offer.c
      if (connected(sums, refOf(start), end.name)) continue
      sums.push([refOf(start), end.name])
      chosen.push(offer)
    }
  return chosen
    .sort((a, b) => b.weight - a.weight || a.c.terms.length - b.c.terms.length)
    .slice(0, MOST_SUGGESTIONS)
    .map((o) => o.suggestion)
}

// ---------------------------------------------------------------- near misses
export interface NearMiss {
  id: string
  /** "Subtotal plus tax equals the total" */
  sentence: string
  /** testIds */
  fits: string[]
  misses: {
    testId: string
    /** The sum minus the printed total. */
    difference: number
    /** Extra amounts of that paper whose size is the difference. */
    candidates: string[]
  }[]
}

/** The sum minus what is printed for it. Null when an amount of it cannot be read. */
function difference(
  c: Candidate,
  x: Example,
  optional: (a: Amount) => boolean
): number | null {
  let sum: number | null
  if ("field" in c.start) sum = numberIn(x.readings.cells[c.start.field.name])
  else {
    const { table, col } = c.start
    const reading = x.readings.tables[table]
    const values = reading?.rows.map((row) => numberIn(row[col])) ?? []
    sum =
      reading?.complete && values.every((v) => v !== null)
        ? values.reduce((a, b) => a! + b!, 0)
        : null
  }
  for (const term of c.terms) {
    const cell = x.readings.cells[term.name]
    const n = numberIn(cell)
    if (n === null) {
      if (cell?.status === "missing" && optional(term)) continue
      return null
    }
    if (sum !== null) sum += term.kind === "discount" ? -Math.abs(n) : n
  }
  const end = numberIn(x.readings.cells[c.end.name])
  // Rounded, so that 0.1 + 0.2 is 0.3
  return sum === null || end === null
    ? null
    : Math.round((sum - end) * 1e6) / 1e6
}

/**
 * Sums that come out right on some papers and are off on a good one. Such a sum is not offered: the person is
 * asked about it, and an amount of the size of the difference may turn out to be of another kind.
 */
export function nearMisses(
  def: WorkflowDefinition,
  examples: Example[]
): NearMiss[] {
  const missing = notAlwaysPrinted(examples)

  const found = candidates(def, examples).flatMap((c) => {
    const ends = [c.end, ...("field" in c.start ? [c.start.field] : [])]
    const check = sumCheck(c, missing)
    const sentence = inWords(def, c, missing, examples, true)
    const definition = withCheck(def, check, sentence, [...ends, ...c.terms])
    if (!definition) return []
    const alone = { ...definition, formula: check }
    const used = new Set([...ends, ...c.terms].map((a) => a.name))

    const fits: Example[] = []
    const misses: NearMiss["misses"] = []
    for (const x of examples) {
      if (verdictOf(alone, x) === "pass") {
        if (ends.every((a) => printed(x, a.name))) fits.push(x)
        continue
      }
      // A paper marked as a problem may well not add up
      const off = x.expected === "pass" ? difference(c, x, missing) : null
      if (!off) continue
      misses.push({
        testId: x.testId,
        difference: off,
        candidates: x.extras
          .filter(({ field, kind }) => {
            const n = numberIn(x.readings.cells[field.name])
            return (
              !used.has(field.name) &&
              kind !== "total" &&
              n !== null &&
              Math.abs(n) === Math.abs(off)
            )
          })
          .map((e) => e.field.name),
      })
    }
    const good = fits.filter((x) => x.expected === "pass").length
    const explained = misses.filter((m) => m.candidates.length).length
    // Seen on two papers, and on two good ones once the question is answered
    if (
      !misses.length ||
      fits.length < FEWEST_FITS ||
      !good ||
      good + explained < FEWEST_FITS ||
      !c.terms.every((t) => fits.some((x) => printed(x, t.name)))
    )
      return []
    const near: NearMiss = {
      id: `near:${[refOf(c.start), ...c.terms.map((t) => t.name), c.end.name].join(" ")}`,
      sentence,
      fits: fits.map((x) => x.testId),
      misses,
    }
    return [{ c, near, explained }]
  })

  // Those with an answer to give first, then the most papers, then the simplest
  found.sort(
    (a, b) =>
      b.explained - a.explained ||
      b.near.fits.length - a.near.fits.length ||
      a.c.terms.length - b.c.terms.length
  )
  // Nothing about amounts that the rule ties already, or that an offered sum ties
  const sums = [
    def,
    ...suggestChecks(def, examples).map((s) => s.definition),
  ].flatMap((d) => tiedByRule(d.formula))
  const chosen: NearMiss[] = []
  for (const { c, near } of found) {
    if (connected(sums, refOf(c.start), c.end.name)) continue
    sums.push([refOf(c.start), c.end.name])
    chosen.push(near)
  }
  return chosen.slice(0, MOST_NEAR_MISSES)
}

// ---------------------------------------------------------------- broken copies
const shown = (cell: Cell) => cell.source?.trim() || String(cell.value)

const withCell = (readings: Readings, name: string, cell: Cell): Readings => ({
  ...readings,
  cells: { ...readings.cells, [name]: cell },
})
const NOT_SEEN: Cell = { status: "missing", value: null, source: null }

interface Copy {
  what: string
  example: Example
}

/** The total read from another line of the same paper. */
function wrongTotals(
  known: Amount[],
  def: WorkflowDefinition,
  x: Example
): Copy[] {
  return known
    .filter((a) => a.kind === "total")
    .flatMap((total) => {
      const real = numberIn(x.readings.cells[total.name])
      if (real === null) return []
      const paper = documentOf(total.name)
      const here = known.filter((a) => documentOf(a.name) === paper)
      const copy = (what: string, readings: Readings): Copy => ({
        what,
        example: { ...x, readings },
      })
      const wrong = (cell?: Cell): cell is Cell =>
        numberIn(cell) !== null && numberIn(cell) !== real

      const copies = here
        .filter((a) => a.kind === "subtotal" || a.kind === "other")
        .flatMap((other) => {
          const cell = x.readings.cells[other.name]
          if (!wrong(cell)) return []
          const word =
            other.kind === "subtotal"
              ? "subtotal"
              : lower(
                  x.extras.find((e) => e.field.name === other.name)?.label ??
                    "amount"
                )
          return [
            copy(
              `the ${word} ${shown(cell)} as the total`,
              withCell(x.readings, total.name, cell)
            ),
          ]
        })

      for (const { table, col } of itemColumns(def, paper)) {
        const cell = x.readings.tables[table]?.rows[0]?.[col]
        if (wrong(cell))
          copies.push(
            copy(
              `the first item ${shown(cell)} as the total`,
              withCell(x.readings, total.name, cell)
            )
          )
      }

      // A photo cut off below the subtotal: what is printed under it is not seen either
      const under = here.filter(
        (a) => (a.kind === "tax" || a.kind === "service") && printed(x, a.name)
      )
      for (const sub of here.filter((a) => a.kind === "subtotal")) {
        const cell = x.readings.cells[sub.name]
        if (!under.length || !wrong(cell)) continue
        let readings = withCell(x.readings, total.name, cell)
        for (const a of under) readings = withCell(readings, a.name, NOT_SEEN)
        copies.push(
          copy(
            `the paper cut off under the subtotal: ${shown(cell)} read as the total, no ${list(
              under.map((a) => WORDS[a.kind]!),
              "or"
            )}`,
            readings
          )
        )
      }
      return copies
    })
}

/** As if the last line of a list had been forgotten. A line without an amount would change nothing. */
function shortTables(def: WorkflowDefinition, x: Example): Copy[] {
  return def.documents.flatMap(({ key }) =>
    itemColumns(def, key).flatMap(({ table, col }) => {
      const reading = x.readings.tables[table]
      const last = reading ? reading.rows.length - 1 : 0
      const cell = reading?.rows[last]?.[col]
      if (!reading || last < 1 || !numberIn(cell)) return []
      const tables = {
        ...x.readings.tables,
        [table]: { ...reading, rows: reading.rows.slice(0, last) },
      }
      const matches = x.matches.map((m) => ({
        ...m,
        pairs: m.pairs
          .filter((p) => m.from !== table || p.from !== last)
          .map((p) =>
            m.to === table ? { ...p, to: p.to.filter((r) => r !== last) } : p
          ),
      }))
      return [
        {
          what: `the last item ${shown(cell!)} left out`,
          example: { ...x, matches, readings: { ...x.readings, tables } },
        },
      ]
    })
  )
}

export function tryBroken(
  before: WorkflowDefinition,
  after: WorkflowDefinition,
  examples: Example[]
): BrokenCopy[] {
  const known = amounts(after, examples)
  return examples.flatMap((x) =>
    [...wrongTotals(known, after, x), ...shortTables(after, x)].map(
      ({ what, example }) => ({
        testId: x.testId,
        what,
        before: verdictOf(before, example),
        after: verdictOf(after, example),
      })
    )
  )
}

// ---------------------------------------------------------------- borrowed numbers
/** Numbers that anybody may write in a rule. */
const SMALL = new Set([0, 1, 2, 100])
const SCALES: Record<string, number> = {
  k: 1e3,
  thousand: 1e3,
  lakh: 1e5,
  m: 1e6,
  mn: 1e6,
  million: 1e6,
  crore: 1e7,
}

/** Every value that the typed words can stand for: "55.000", "55,000" and "55k" are all 55000. */
function typedNumbers(typed: string[]): Set<number> {
  const found = new Set<number>()
  const number =
    /(\d+(?:[.,' ]\d{3})*(?:[.,]\d+)?|\d+)(?:\s?(k|thousand|lakh|mn|million|crore|m)(?![a-z]))?/gi
  for (const [, digits = "", scale] of typed.join("\n").matchAll(number)) {
    const factor = scale ? SCALES[scale.toLowerCase()]! : 1
    // A point or a comma may group thousands or start the decimals, so both are taken
    for (const text of [
      digits.replace(/[,' ]/g, ""),
      digits.replace(/[.' ]/g, "").replace(",", "."),
      digits.replace(/[.,' ]/g, ""),
    ])
      if (Number.isFinite(Number(text))) found.add(Number(text) * factor)
  }
  return found
}

/** The fixed numbers of a formula, the allowed differences too. */
export function ruleNumbers(node: unknown): number[] {
  if (typeof node !== "object" || node === null) return []
  return Object.entries(node).flatMap(([key, v]) => {
    if (typeof v === "number")
      return ["const", "abs", "pct"].includes(key) ? [v] : []
    return ruleNumbers(v)
  })
}

export function borrowedNumbers(
  def: WorkflowDefinition,
  examples: Example[],
  typed: string[]
): number[] {
  const read = new Set(
    examples.flatMap((x) =>
      [
        ...Object.values(x.readings.cells),
        ...Object.values(x.readings.tables).flatMap((t) =>
          t.rows.flatMap((r) => Object.values(r))
        ),
      ].flatMap((cell) => {
        const n = numberIn(cell)
        return n === null ? [] : [Math.abs(n)]
      })
    )
  )
  // A label is words from a paper, so a number in it was read from there too
  for (const n of typedNumbers(
    examples.flatMap((x) => x.extras.map((e) => e.label))
  ))
    read.add(n)
  const said = typedNumbers(typed)
  return [...new Set(ruleNumbers(def.formula))].filter(
    (n) =>
      read.has(Math.abs(n)) && !SMALL.has(Math.abs(n)) && !said.has(Math.abs(n))
  )
}
