/**
 * Works out a formula from what was read: true (pass), false (problem) or unknown (not sure).
 * Nothing here throws on odd data. What cannot be used is unknown.
 */
import {
  asksNeeded,
  comparison,
  declared,
  describeTolerance,
  describeValue,
  documentOf,
  isComparison,
  isThere,
  kindOfType,
  list,
  paperName,
  placeOf,
  sentence,
  subject,
  tableName,
  tableOf,
  yesNo,
  type Step,
} from "./derive"
import {
  dayNumber,
  dayToIso,
  formatValue,
  fromExact,
  isTrailingMinus,
  ONE,
  parseCell,
  round,
  sameText,
  sharedUnit,
  toExact,
  unitOf,
  type Unit,
} from "./values"
import type {
  Cell,
  CompareOp,
  Evaluation,
  EvaluationInput,
  Expr,
  FieldType,
  Finding,
  Readings,
  Tolerance,
  ValueExpr,
  Verdict,
  WorkflowDefinition,
} from "./types"

type Truth = boolean | null
/**
 * One thing that led to an answer. The text says what is on the papers, not whether it is good,
 * so it stays right inside a "not". `truth` says which way it pushed.
 */
interface Fact {
  truth: Truth
  text: string
  /** Names the row. Left out when the fact is about a whole paper or table. */
  item?: string
  refs: string[]
  opinion?: boolean
}
export interface Result {
  truth: Truth
  /** Holds at least one fact with the same truth, and no false fact unless the truth is false. */
  facts: Fact[]
}
export interface Context {
  def: WorkflowDefinition
  input: EvaluationInput
  row: { table: string; index: number } | null
  /** Rows without a name that are counted to this item as well, in one of the cases being tried. */
  also?: Record<string, number[]>
  /** Inside "taken_off", where the minus sign of an amount makes no difference. */
  signless?: boolean
}

const single = (fact: Fact): Result => ({ truth: fact.truth, facts: [fact] })
const doubt = (text: string, refs: string[] = [], item?: string): Fact => ({
  truth: null,
  text,
  refs,
  item,
})

// ---------------------------------------------------------------- cells and tables
const wasSent = (ctx: Context, name: string) =>
  !ctx.input.readings.missingDocuments.includes(documentOf(name))

/** One value on a paper, with everything needed to talk about it. */
function locate(ctx: Context, ref: { field: string } | { col: string }) {
  const { def, input, row } = ctx
  const declaration = declared(def, ref, row?.table ?? null)
  const base = {
    type: declaration?.type ?? ("text" as FieldType),
    description: declaration?.description ?? "a value",
  }
  if ("field" in ref)
    return {
      ...base,
      name: ref.field,
      ref: ref.field,
      item: undefined,
      cell: input.readings.cells[ref.field],
    }
  if (!row)
    return { ...base, name: "", ref: ref.col, item: undefined, cell: undefined }
  return {
    ...base,
    name: row.table,
    ref: `${row.table}[${row.index}].${ref.col}`,
    item: itemName(ctx, row.table, row.index),
    cell: rowsOf(ctx, row.table)[row.index]?.[ref.col],
  }
}
type Place = ReturnType<typeof locate>

const rowsOf = (ctx: Context, table: string) =>
  wasSent(ctx, table) ? (ctx.input.readings.tables[table]?.rows ?? []) : []

const itemCell = (ctx: Context, table: string, index: number) =>
  rowsOf(ctx, table)[index]?.[tableOf(ctx.def, table)?.itemColumn ?? ""]

function readName(ctx: Context, table: string, index: number): string {
  const cell = itemCell(ctx, table, index)
  return cell?.status === "found" ? String(cell.value ?? "").trim() : ""
}
const itemName = (ctx: Context, table: string, index: number) =>
  readName(ctx, table, index) || `Row ${index + 1}`

/** The rows whose name could not be read. Each of them may be any item. */
const nameless = (ctx: Context, table: string) =>
  rowsOf(ctx, table).flatMap((_, i) => (readName(ctx, table, i) ? [] : [i]))

const unnamed = (ctx: Context, table: string, index: number) =>
  `the name in row ${index + 1} of ${tableName(ctx.def, table)} (${paperName(ctx.def, table)}) could not be read`

const isClear = (c?: Cell) => c?.status === "found" || c?.status === "missing"
/** The same words are often read with another full stop, comma or capital on a second photo. */
const wording = (value: Cell["value"]) =>
  typeof value === "string"
    ? sameText(value.replace(/[.,]+(?=\s|$)/g, " "))
    : value
/** True unless some column surely differs: a hidden value may well be the same one. */
export function sameRow(
  a: Record<string, Cell>,
  b: Record<string, Cell>
): boolean {
  const names = new Set([...Object.keys(a), ...Object.keys(b)])
  return [...names].every((n) => {
    const x = a[n]
    const y = b[n]
    if (isClear(x) && isClear(y))
      return x!.status === y!.status && wording(x!.value) === wording(y!.value)
    return !x?.source || !y?.source || x.source === y.source
  })
}

/** Why this table cannot prove that something is absent, or null when it is complete. */
function tableDoubt(ctx: Context, table: string): Fact | null {
  const name = tableName(ctx.def, table)
  if (!wasSent(ctx, table))
    return doubt(
      `${paperName(ctx.def, table)} was not sent, so ${name} could not be checked`,
      [table]
    )
  const reading = ctx.input.readings.tables[table]
  if (!reading) return doubt(`could not read ${name}`, [table])
  const { rows, complete } = reading
  if (rows.length === 0)
    return doubt(`could not read any row in ${name}`, [table])
  if (!complete)
    return doubt(`some rows in ${name} may be missing or read twice`, [table])
  if (rows.some((r, i) => i > 0 && sameRow(rows[i - 1]!, r)))
    return doubt(
      `the same row appears twice in a row in ${name}, so it may have been read twice`,
      [table]
    )
  return null
}

const notSent = (ctx: Context, place: Place) =>
  doubt(
    `${paperName(ctx.def, place.name)} was not sent, so ${isThere(place.description, false)}`,
    [place.ref]
  )

function cellDoubt(ctx: Context, place: Place): Fact {
  if (place.name && !wasSent(ctx, place.name)) return notSent(ctx, place)
  const { cell, ref, item } = place
  const name = subject(place.description)
  if (cell?.status === "missing")
    return doubt(`could not find ${name}`, [ref], item)
  if (cell?.status === "ambiguous") {
    const printed = cell.source?.trim()
    const why = printed
      ? `, because “${printed}” is not clear or can mean more than one thing`
      : ""
    return doubt(`could not be sure of ${name}${why}`, [ref], item)
  }
  return doubt(`could not read ${name}`, [ref], item)
}

// ---------------------------------------------------------------- values
type Value =
  /** `unit`: what is printed beside it. None can be seen beside most numbers, and a number in the rule has none. */
  | { kind: "number"; n: bigint; money: boolean; unit?: Unit | null }
  | { kind: "date"; day: number }
  | { kind: "text"; text: string }
  | { kind: "boolean"; yes: boolean }
  | { kind: "list"; items: string[] }
interface Got {
  /** Null when unknown. Then `doubts` says why. */
  value: Value | null
  doubts: Fact[]
  refs: string[]
  item?: string
  /** The signs of the amounts from the papers that went into the value. */
  signs?: Signs
}
interface Signs {
  plus: boolean
  minus: boolean
  /** An amount of money printed with a minus sign. */
  owed: boolean
}
const signsOf = (parts: Got[]): Signs => ({
  plus: parts.some((p) => p.signs?.plus),
  minus: parts.some((p) => p.signs?.minus),
  owed: parts.some((p) => p.signs?.owed),
})
const known = (value: Value, refs: string[] = [], item?: string): Got => ({
  value,
  doubts: [],
  refs,
  item,
})
const unknown = (...doubts: Fact[]): Got => ({
  value: null,
  doubts,
  refs: doubts.flatMap((d) => d.refs),
})

/** Null when the value does not fit the type. */
function typed(raw: unknown, type: FieldType): Value | null {
  const kind = kindOfType(type)
  if (kind === "number" && typeof raw === "number") {
    const n = toExact(raw)
    return n === null ? null : { kind, n, money: type === "money" }
  }
  if (kind === "boolean" && typeof raw === "boolean") return { kind, yes: raw }
  if (kind === "text" && typeof raw === "string") return { kind, text: raw }
  if (kind === "date" && typeof raw === "string") {
    const day = dayNumber(raw)
    return day === null ? null : { kind, day }
  }
  return null
}

export function show(value: Value): string {
  switch (value.kind) {
    case "number":
      return formatValue(fromExact(value.n), value.money ? "money" : "number")
    case "date":
      return formatValue(dayToIso(value.day), "date")
    case "text":
      return value.text.trim()
    case "boolean":
      return value.yes ? "yes" : "no"
    case "list":
      return value.items.join(", ")
  }
}

function fromCell(ctx: Context, place: Place): Got {
  const { cell, type, ref, item, name } = place
  const value =
    cell?.status === "found" && name && wasSent(ctx, name)
      ? typed(cell.value, type)
      : null
  if (!value) return unknown(cellDoubt(ctx, place))
  if (value.kind !== "number") return known(value, [ref], item)
  const source = cell?.source ?? ""
  if (value.money && !ctx.signless && isTrailingMinus(source))
    return unknown(
      doubt(
        `could not be sure of ${subject(place.description)}, because “${source.trim()}” may be a minus or a plain price`,
        [ref],
        item
      )
    )
  value.unit = unitOf(source)
  const minus = value.n < 0n
  const signs = { plus: value.n > 0n, minus, owed: minus && value.money }
  return { ...known(value, [ref], item), signs }
}

type Units = (Unit | null | undefined)[]
/** The unit that all of these share, or the first two that differ. Numbers without one are left out. */
function commonUnit(units: Units): { unit: Unit | null } | { differ: string } {
  let unit: Unit | null = null
  for (const next of units) {
    if (!next) continue
    const both: Unit | null = unit ? sharedUnit(unit, next) : next
    if (!both) return { differ: `in ${unit!.shown} and in ${next.shown}` }
    unit = both
  }
  return { unit }
}
const unitIn = ({ value }: Got) =>
  value?.kind === "number" ? value.unit : null

export function valueOf(v: ValueExpr, ctx: Context): Got {
  if ("field" in v || "col" in v) return fromCell(ctx, locate(ctx, v))
  if ("today" in v) {
    const day = typed(ctx.input.today, "date")
    return day ? known(day) : unknown(doubt("today's date is not known"))
  }
  if ("const" in v) {
    const raw = v.const
    if (Array.isArray(raw)) return known({ kind: "list", items: raw })
    const value =
      typed(raw, "number") ?? typed(raw, "text") ?? typed(raw, "boolean")
    return value
      ? known(value)
      : unknown(doubt("the rule has a value that cannot be used"))
  }
  if ("days" in v) {
    const got = v.days.map((x) => asDate(valueOf(x, ctx)))
    const [from, until] = got.map((g) => g.value)
    if (from?.kind === "date" && until?.kind === "date")
      return combined(got, BigInt(until.day - from.day) * ONE, false)
    return unknown(...doubtsOf(got, v.days, "date", ctx))
  }
  if ("add" in v) return calculate(v.add, ctx, (a, b) => a + b)
  if ("sub" in v) {
    const [from, cut] = v.sub
    const got = valueOf(cut, ctx)
    // Taking away "-5,000" adds it. A rule saved without "taken_off" must not pass for that
    if (got.value && got.signs?.owed)
      return unknown(
        doubt(
          `cannot tell whether to take away or add ${describe(cut, ctx)}, because it is printed with a minus sign`,
          got.refs,
          got.item
        )
      )
    return calculate([from, cut], ctx, (a, b) => a - b)
  }
  if ("taken_off" in v) return takenOff(v.taken_off, ctx)
  if ("mul" in v)
    return calculate(v.mul, ctx, (a, b) => (a * b) / ONE, amountUnit)
  if ("min" in v) return calculate(v.min, ctx, (a, b) => (a < b ? a : b))
  if ("max" in v) return calculate(v.max, ctx, (a, b) => (a > b ? a : b))
  if ("div" in v) {
    const by = valueOf(v.div[1], ctx)
    if (by.value?.kind === "number" && by.value.n === 0n)
      return unknown(
        doubt(
          `cannot divide by ${describe(v.div[1], ctx)}, because it is 0`,
          by.refs,
          by.item
        )
      )
    return calculate(
      v.div,
      ctx,
      (a, b) => (a * ONE) / b,
      ([a, ...by]) => (by.some((u) => u?.money) ? null : amountUnit([a]))
    )
  }
  if ("sum" in v) return total(ctx, v.sum.table, v.sum.where, v.sum.col)
  if ("count" in v) return total(ctx, v.count.table, v.count.where)
  if ("matched" in v) return matchedValue(v.matched, ctx)
  // Every operation is above. A rule that was saved wrongly must still get an answer
  v satisfies never
  return unknown(doubt("the rule has a step that is not known"))
}

/** The size of what is printed, whichever way its sign is written. */
function takenOff(v: ValueExpr, ctx: Context): Got {
  const got = valueOf(v, { ...ctx, signless: true })
  if (got.value?.kind !== "number")
    return unknown(...doubtsOf([got], [v], "number", ctx))
  if (got.signs?.plus && got.signs.minus)
    return unknown(
      doubt(
        `cannot tell how much is taken off by ${describe(v, ctx)}, because some amounts have a minus sign and others do not`,
        got.refs,
        got.item
      )
    )
  const { n } = got.value
  return {
    ...got,
    value: { ...got.value, n: n < 0n ? -n : n },
    signs: { plus: n !== 0n, minus: false, owed: false },
  }
}

const describe = (v: ValueExpr, ctx: Context) =>
  describeValue(ctx.def, v, ctx.row?.table ?? null)

/** A price times a number of bags is an amount of money. Of other units nobody knows what comes out. */
function amountUnit(units: Units): Unit | null {
  const money = units.filter((u) => u?.money)
  return money.length === 1 ? money[0]! : null
}

const combined = (
  parts: Got[],
  n: bigint,
  money: boolean,
  unit?: Unit | null
): Got => ({
  ...known({ kind: "number", n, money, unit }, [
    ...new Set(parts.flatMap((p) => p.refs)),
  ]),
  item: parts.find((p) => p.item)?.item,
  signs: signsOf(parts),
})

/** A date written in the rule arrives as text. */
function asDate(got: Got): Got {
  const day =
    got.value?.kind === "text" ? typed(got.value.text.trim(), "date") : null
  return day ? { ...got, value: day } : got
}

/** The doubts of values that are unknown, and one for each value of the wrong kind. */
const doubtsOf = (
  got: Got[],
  from: ValueExpr[],
  kind: "number" | "date",
  ctx: Context
): Fact[] =>
  got.flatMap((g, i) => {
    if (!g.value) return g.doubts
    if (g.value.kind === kind) return []
    return [
      doubt(`${describe(from[i]!, ctx)} is not a ${kind}`, g.refs, g.item),
    ]
  })

function calculate(
  parts: ValueExpr[],
  ctx: Context,
  step: (a: bigint, b: bigint) => bigint,
  /** For multiplying and dividing. Otherwise all parts must have the same unit. */
  unitAfter?: (units: Units) => Unit | null
): Got {
  const got = parts.map((p) => valueOf(p, ctx))
  const numbers = got.flatMap((g) =>
    g.value?.kind === "number" ? [g.value] : []
  )
  if (numbers.length < got.length)
    return unknown(...doubtsOf(got, parts, "number", ctx))
  if (numbers.length === 0)
    return unknown(doubt("the rule has a calculation with nothing in it"))
  const units = numbers.map((x) => x.unit)
  const common = unitAfter ? { unit: unitAfter(units) } : commonUnit(units)
  if ("differ" in common)
    return unknown(
      doubt(
        `cannot calculate with ${list(parts.map((p) => describe(p, ctx)))}, because they are ${common.differ}`,
        got.flatMap((g) => g.refs),
        got.find((g) => g.item)?.item
      )
    )
  return combined(
    got,
    numbers.map((x) => x.n).reduce(step),
    numbers.some((x) => x.money),
    common.unit
  )
}

/** Adds up a column, or counts the rows when no column is given. */
function total(ctx: Context, table: string, where?: Expr, col?: string): Got {
  const incomplete = tableDoubt(ctx, table)
  if (incomplete) return unknown(incomplete)
  const parts: Got[] = []
  const doubts: Fact[] = []
  let n = 0n
  rowsOf(ctx, table).forEach((_, index) => {
    const inRow = { ...ctx, row: { table, index } }
    // Which rows count is decided on the values as they are read
    const counts = where
      ? evalExpr(where, { ...inRow, signless: false })
      : null
    if (counts?.truth === false) return
    if (counts?.truth === null) {
      doubts.push(...counts.facts.filter((f) => f.truth === null))
      return
    }
    if (col === undefined) {
      n += ONE
      return
    }
    const got = valueOf({ col }, inRow)
    parts.push(got)
    if (got.value?.kind === "number") n += got.value.n
    else doubts.push(...doubtsOf([got], [{ col }], "number", inRow))
  })
  if (doubts.length) return unknown(...doubts)
  const money =
    col !== undefined && declared(ctx.def, { col }, table)?.type === "money"
  const common = commonUnit(parts.map(unitIn))
  if ("differ" in common)
    return unknown(
      doubt(
        `cannot add up ${describeValue(ctx.def, { col: col! }, table)}, because some rows are ${common.differ}`,
        [table]
      )
    )
  const sum = combined(parts, n, money, common.unit)
  return { ...sum, refs: [table, ...sum.refs], item: undefined }
}

// ---------------------------------------------------------------- rows that name the same item
/** The rows of another table for the current row. "absent": surely none. */
type Match =
  | { is: "found"; rows: number[] }
  | { is: "absent"; fact: Fact }
  | { is: "unknown"; fact: Fact }

function findMatch(ctx: Context, to: string): Match {
  const place = placeOf(ctx.def, to, ctx.row?.table ?? null)
  if (!ctx.row)
    return { is: "unknown", fact: doubt("there is no row to match") }
  const { table: from, index } = ctx.row
  const item = itemName(ctx, from, index)
  const refs = [`${from}[${index}]`]
  const notSure = (text: string): Match => ({
    is: "unknown",
    fact: doubt(text, refs, item),
  })
  const incomplete = tableDoubt(ctx, to)
  if (rowsOf(ctx, to).length === 0 && incomplete)
    return { is: "unknown", fact: incomplete }

  const pairs = ctx.input.matches
    .filter((m) => m.from === from && m.to === to)
    .flatMap((m) => m.pairs)
  const mine = pairs.filter((p) => p.from === index)
  const pair = mine[0]
  if (!pair || mine.length > 1)
    return notSure(`could not tell whether this item is ${place}`)
  if (!pair.sure)
    return notSure(
      pair.to.length
        ? `it is not certain which item ${place} is the same one`
        : `it is not certain that this item is not ${place}`
    )
  if (pair.to.length === 0) {
    if (incomplete) return notSure(`not found ${place}, but ${incomplete.text}`)
    // A name that could not be read might be this very item
    const [other] = nameless(ctx, to)
    if (other !== undefined)
      return notSure(`not found ${place}, but ${unnamed(ctx, to, other)}`)
    if (!readName(ctx, from, index))
      return notSure(`not found ${place}, but ${unnamed(ctx, from, index)}`)
    return { is: "absent", fact: doubt(`not found ${place}`, refs, item) }
  }
  const rows = [...new Set(pair.to)]
  if (rows.some((r) => !rowsOf(ctx, to)[r]))
    return notSure(`could not tell whether this item is ${place}`)
  if (pairs.some((p) => p !== pair && p.to.some((r) => rows.includes(r))))
    return notSure(`the same row ${place} was matched with more than one item`)
  const claimant = nameless(ctx, from).find((i) => i !== index)
  if (claimant !== undefined)
    return notSure(
      `${unnamed(ctx, from, claimant)}, so it may be the same item as this one`
    )
  return { is: "found", rows }
}

function matchedValue(
  { table, col }: { table: string; col: string },
  ctx: Context
): Got {
  const match = findMatch(ctx, table)
  if (match.is !== "found") return unknown(match.fact)
  const incomplete = tableDoubt(ctx, table)
  if (incomplete) return unknown(incomplete)

  const item = ctx.row ? itemName(ctx, ctx.row.table, ctx.row.index) : undefined
  const rows = [...match.rows, ...(ctx.also?.[table] ?? [])]
  const got = rows.map((index) =>
    valueOf({ col }, { ...ctx, row: { table, index } })
  )
  const doubts = got.flatMap((g) => g.doubts)
  if (doubts.length) return unknown(...doubts)
  const refs = got.flatMap((g) => g.refs)
  const first = got[0]!.value!
  if (first.kind === "number") {
    const n = got.reduce((s, g) => s + (g.value as typeof first).n, 0n)
    const common = commonUnit(got.map(unitIn))
    if ("differ" in common)
      return unknown(
        doubt(
          `the matching rows ${placeOf(ctx.def, table, ctx.row?.table ?? null)} are ${common.differ}`,
          refs,
          item
        )
      )
    const value = { ...first, n, unit: common.unit }
    return { ...known(value, refs, item), signs: signsOf(got) }
  }
  if (got.every((g) => compare("eq", first, g.value!) === true))
    return known(first, refs, item)
  return unknown(
    doubt(
      `several rows ${placeOf(ctx.def, table, ctx.row?.table ?? null)} say different things`,
      refs,
      item
    )
  )
}

// ---------------------------------------------------------------- comparing
/** Left minus right as a number, or null when they are not both numbers or both dates. */
function difference(a: Value, b: Value): bigint | null {
  if (a.kind === "number" && b.kind === "number") return round(a.n - b.n)
  if (a.kind === "date" && b.kind === "date") return BigInt(a.day - b.day) * ONE
  return null
}

function margin(right: Value, allow: Tolerance = {}): bigint {
  const abs = toExact(allow.abs ?? 0) ?? 0n
  if (right.kind !== "number") return abs
  const pct = toExact(allow.pct ?? 0) ?? 0n
  const size = right.n < 0n ? -right.n : right.n
  return abs + (size * pct) / (100n * ONE)
}

function compare(op: CompareOp, a: Value, b: Value, allow?: Tolerance): Truth {
  const diff = difference(a, b)
  if (diff === null) {
    if (op !== "eq" && op !== "ne") return null
    let same: boolean
    if (a.kind === "text" && b.kind === "text")
      same = sameText(a.text) === sameText(b.text)
    else if (a.kind === "boolean" && b.kind === "boolean")
      same = a.yes === b.yes
    else return null
    return same === (op === "eq")
  }
  const extra = round(margin(b, allow))
  switch (op) {
    case "eq":
      return diff <= extra && diff >= -extra
    case "ne":
      return diff > extra || diff < -extra
    case "lt":
      return diff < extra
    case "le":
      return diff <= extra
    case "gt":
      return diff > -extra
    case "ge":
      return diff >= -extra
  }
}

/** A date written in the rule is compared as a date when the other side is one. */
function sameKind(a: Got, b: Got): [Got, Got] {
  if (a.value?.kind === "date") return [a, asDate(b)]
  if (b.value?.kind === "date") return [asDate(a), b]
  return [a, b]
}

// ---------------------------------------------------------------- rows without a name
/** The tables whose matching rows these values read. A `where` has its own rows and is looked at there. */
function matchedTables(x: unknown): string[] {
  if (typeof x !== "object" || x === null) return []
  if ("matched" in x)
    return [(x as { matched: { table: string } }).matched.table]
  return Object.entries(x).flatMap(([key, v]) =>
    key === "where" ? [] : matchedTables(v)
  )
}

/** More than this and the cases are not tried one by one. */
const MOST_NAMELESS = 4

/**
 * A matched value may leave out rows without a name. The check is run with none of them, some and all
 * of them counted to this item. It is sure only when the answer is the same every time.
 */
function inEveryCase(
  values: ValueExpr[],
  ctx: Context,
  run: (ctx: Context) => Result
): Result {
  const spare = [...new Set(matchedTables(values))].flatMap((table) => {
    const match = findMatch(ctx, table)
    if (match.is !== "found") return []
    return nameless(ctx, table)
      .filter((row) => !match.rows.includes(row))
      .map((row) => ({ table, row }))
  })
  const [first] = spare
  // Rows counted for an outer item do not belong to this one
  if (!first) return run({ ...ctx, also: undefined })
  const unsure = () => {
    const { table: from, index } = ctx.row!
    return single(
      doubt(
        `${unnamed(ctx, first.table, first.row)}, so it may be this item too, which would change the answer`,
        [`${first.table}[${first.row}]`, `${from}[${index}]`],
        itemName(ctx, from, index)
      )
    )
  }
  const without = run({ ...ctx, also: undefined })
  if (without.truth === null) return without
  if (spare.length > MOST_NAMELESS) return unsure()
  for (let picked = 1; picked < 1 << spare.length; picked++) {
    const also: Record<string, number[]> = {}
    spare.forEach(({ table, row }, i) => {
      if (picked & (1 << i)) (also[table] ??= []).push(row)
    })
    if (run({ ...ctx, also }).truth !== without.truth) return unsure()
  }
  return without
}

function evalComparison(
  { op, sides, allow }: NonNullable<ReturnType<typeof comparison>>,
  ctx: Context
): Result {
  const [a, b] = sameKind(valueOf(sides[0], ctx), valueOf(sides[1], ctx))
  const item = a.item ?? b.item
  const refs = [...new Set([...a.refs, ...b.refs])]
  if (!a.value || !b.value)
    return { truth: null, facts: [...a.doubts, ...b.doubts] }
  const common = commonUnit([unitIn(a), unitIn(b)])
  if ("differ" in common)
    return single(
      doubt(
        `cannot compare ${describe(sides[0], ctx)} (${show(a.value)}) with ${describe(sides[1], ctx)} (${show(b.value)}), because they are ${common.differ}`,
        refs,
        item
      )
    )
  const truth = compare(op, a.value, b.value, allow)
  if (truth === null)
    return single(
      doubt(
        `cannot compare ${describe(sides[0], ctx)} (${show(a.value)}) with ${describe(sides[1], ctx)} (${show(b.value)})`,
        refs,
        item
      )
    )
  const text =
    // The rule may put the fixed value first. People expect the value on the paper first.
    "const" in sides[0] && !("const" in sides[1])
      ? comparisonText(sides[1], b.value, sides[0], a.value, ctx)
      : comparisonText(sides[0], a.value, sides[1], b.value, ctx)
  const note = marginNote(op, a.value, b.value, truth, allow)
  return single({ truth, text: text + note, refs, item })
}

function comparisonText(
  left: ValueExpr,
  a: Value,
  right: ValueExpr,
  b: Value,
  ctx: Context
): string {
  const table = ctx.row?.table
  const name = describe(left, ctx)
  if (table && "col" in left && "matched" in right) {
    const { col, table: other } = right.matched
    const otherName = describe(
      { col },
      { ...ctx, row: { table: other, index: 0 } }
    )
    // "billed 100, delivered 90", or "price is 9 on the bill and 8 on the order"
    if (name !== otherName) return `${name} ${show(a)}, ${otherName} ${show(b)}`
    return `${name} is ${show(a)} ${placeOf(ctx.def, table, other)} and ${show(b)} ${placeOf(ctx.def, other, table)}`
  }
  if (
    ("field" in left || "col" in left) &&
    a.kind === "boolean" &&
    "const" in right
  )
    return yesNo(locate(ctx, left).description, a.yes)

  const diff = difference(a, b)
  if (diff === 0n && "const" in right) return `${name} is exactly ${show(b)}`
  let relation: string
  if (diff === null)
    relation = compare("eq", a, b) ? "the same as" : "different from"
  else if (diff === 0n)
    relation = a.kind === "date" ? "the same day as" : "equal to"
  else if (a.kind === "date") relation = diff > 0n ? "after" : "before"
  else relation = diff > 0n ? "more than" : "less than"
  const against =
    "const" in right ? show(b) : `${describe(right, ctx)} (${show(b)})`
  return `${name} is ${show(a)}, ${relation} ${against}`
}

/** Mentions the allowed difference when it decided the answer or was not enough. */
function marginNote(
  op: CompareOp,
  a: Value,
  b: Value,
  truth: boolean,
  allow?: Tolerance
): string {
  const words = allow && describeTolerance(allow, a.kind === "date")
  if (!words) return ""
  const strict = compare(op, a, b)
  if (strict && truth) return ""
  const inside = truth === (op !== "ne")
  return inside
    ? `, within the allowed difference of ${words}`
    : `, beyond the allowed difference of ${words}`
}

// ---------------------------------------------------------------- conditions
const decided = (parts: Result[], truth: Truth) =>
  parts
    .filter((p) => p.truth === truth)
    .flatMap((p) => p.facts.filter((f) => f.truth === truth))

function both(parts: Result[]): Result {
  if (parts.some((p) => p.truth === false))
    // The doubts and what passed are kept: a person wants to see how the rest came out. Not each row that passed.
    return {
      truth: false,
      facts: parts
        .flatMap((p) => p.facts)
        .filter((f) => f.truth !== true || f.item === undefined),
    }
  const truth = parts.some((p) => p.truth === null) ? null : true
  return { truth, facts: [...decided(parts, null), ...decided(parts, true)] }
}

function either(parts: Result[]): Result {
  let truth: Truth = false
  if (parts.some((p) => p.truth === true)) truth = true
  else if (parts.some((p) => p.truth === null)) truth = null
  return { truth, facts: decided(parts, truth) }
}

const negate = ({ truth, facts }: Result): Result => {
  const flipped = truth === null ? null : !truth
  return {
    truth: flipped,
    facts: facts
      .filter((f) => f.truth === truth)
      .map((f) => ({ ...f, truth: flipped })),
  }
}

function onlyIf(condition: Result, needed: Result): Result {
  const result = either([negate(condition), needed])
  if (result.truth !== false) return result
  const reasons = decided([condition], true)
  const because = reasons.map((f) => f.text).join(" and ")
  // A problem that only counts because of an AI answer is an opinion too
  const opinion = reasons.some((f) => f.opinion)
  return {
    truth: false,
    facts: decided([needed], false).map((f) => ({
      ...f,
      ...(opinion ? { opinion } : {}),
      text: `${f.text}. This matters because ${because}`,
    })),
  }
}

export function evalExpr(e: Expr, ctx: Context): Result {
  if (isComparison(e)) {
    const parts = comparison(e)
    return inEveryCase(parts.sides, ctx, (c) => evalComparison(parts, c))
  }
  if ("and" in e && e.and.length)
    return both(e.and.map((x) => evalExpr(x, ctx)))
  if ("or" in e && e.or.length) return either(e.or.map((x) => evalExpr(x, ctx)))
  if ("not" in e) return negate(evalExpr(e.not, ctx))
  if ("if" in e) return onlyIf(evalExpr(e.if[0], ctx), evalExpr(e.if[1], ctx))
  if ("in" in e) return inEveryCase(e.in, ctx, (c) => evalText(e.in, "in", c))
  if ("contains" in e)
    return inEveryCase(e.contains, ctx, (c) =>
      evalText(e.contains, "contains", c)
    )
  if ("present" in e) return evalPresent(locate(ctx, e.present), ctx)
  if ("missing" in e) return negate(evalPresent(locate(ctx, e.missing), ctx))
  if ("is_true" in e) {
    const place = locate(ctx, e.is_true)
    const { value, doubts } = fromCell(ctx, place)
    if (value?.kind !== "boolean")
      return single(doubts[0] ?? cellDoubt(ctx, place))
    return single({
      truth: value.yes,
      text: yesNo(place.description, value.yes),
      refs: [place.ref],
      item: place.item,
    })
  }
  if ("every" in e) return evalRows(e.every.table, e.every.check, false, ctx)
  if ("some" in e) return evalRows(e.some.table, e.some.check, true, ctx)
  if ("has_match" in e) {
    const { table } = e.has_match
    const match = findMatch(ctx, table)
    if (match.is === "absent") return single({ ...match.fact, truth: false })
    if (match.is === "unknown") return single(match.fact)
    const { table: from, index } = ctx.row!
    return single({
      truth: true,
      text: `also found ${placeOf(ctx.def, table, from)}`,
      refs: [`${from}[${index}]`, ...match.rows.map((r) => `${table}[${r}]`)],
      item: itemName(ctx, from, index),
    })
  }
  if ("ask" in e) return evalAsk(e.ask, ctx)
  // Every operation is above. Only an empty "and" or "or" can still come here
  e satisfies Step<"and" | "or">
  return single(doubt("the rule has a step that is empty or not known"))
}

function evalPresent(place: Place, ctx: Context): Result {
  const { cell, description, ref, item, name } = place
  if (name && !wasSent(ctx, name))
    return single({ ...notSent(ctx, place), truth: false })
  if (cell?.status !== "found" && cell?.status !== "missing")
    return single(cellDoubt(ctx, place))
  const there = cell.status === "found"
  // "Not signed" is written on the paper, but it does not mean that a signature is there
  if (cell.value === false)
    return single(
      doubt(
        `“${cell.source?.trim() || "no"}” was read for “${description}”, and the rule does not say whether that counts as there`,
        [ref],
        item
      )
    )
  return single({
    truth: there,
    text: isThere(description, there),
    refs: [ref],
    item,
  })
}

function evalText(
  sides: [ValueExpr, ValueExpr],
  op: "in" | "contains",
  ctx: Context
): Result {
  const a = valueOf(sides[0], ctx)
  const b = valueOf(sides[1], ctx)
  if (!a.value || !b.value)
    return { truth: null, facts: [...a.doubts, ...b.doubts] }
  const left = a.value
  const right = b.value
  const refs = [...a.refs, ...b.refs]
  const item = a.item ?? b.item
  const name = describe(sides[0], ctx)

  let truth: Truth = null
  let relation = ""
  if (op === "in" && right.kind === "list" && right.items.length) {
    const same = right.items.map((text) => {
      const [x, y] = sameKind(a, known({ kind: "text", text }))
      return compare("eq", x.value!, y.value!)
    })
    truth = same.includes(true) ? true : same.includes(null) ? null : false
    relation = `${truth ? "one of" : "not one of"} ${show(right)}`
  } else if (
    op === "contains" &&
    left.kind === "text" &&
    right.kind === "text"
  ) {
    const part = sameText(right.text)
    truth = part ? sameText(left.text).includes(part) : null
    relation = `which ${truth ? "contains" : "does not contain"} “${show(right)}”`
  }
  if (truth === null)
    return single(doubt(`cannot check ${name} (${show(left)})`, refs, item))
  return single({
    truth,
    text: `${name} is ${show(left)}, ${relation}`,
    refs,
    item,
  })
}

/** `looking`: true for "some" (one true row decides), false for "every" (one false row decides). */
function evalRows(
  table: string,
  check: Expr,
  looking: boolean,
  ctx: Context
): Result {
  const rows = rowsOf(ctx, table)
  const results = rows.map((_, index) =>
    evalExpr(check, { ...ctx, row: { table, index } })
  )
  const incomplete = tableDoubt(ctx, table)
  if (incomplete) results.push(single(incomplete))
  const result = looking ? either(results) : both(results)
  if (result.truth === null || result.truth === looking) return result
  // One line for the whole table instead of one for every row that is as it should be
  const one = rows.length === 1
  const seen = `checked ${one ? "the only row" : `all ${rows.length} rows`} in ${tableName(ctx.def, table)}`
  const fit = one
    ? looking
      ? "it does not match what was looked for"
      : "it fits"
    : looking
      ? "none matches what was looked for"
      : "every one fits"
  return single({
    truth: result.truth,
    text: `${seen} and ${fit}`,
    refs: [table],
  })
}

function evalAsk(
  ask: Extract<Expr, { ask: unknown }>["ask"],
  ctx: Context
): Result {
  const got = ctx.input.answers.find((a) => a.id === ask.id)
  const question = `“${ask.question.trim()}”`
  const unsent = ask.documents.find((d) => !wasSent(ctx, d))
  // Rules saved earlier may ask about two papers with one id. The answer is about the last of them only.
  const asked = asksNeeded(ctx.def).find((a) => a.id === ask.id)
  const papers = (list: string[] = []) => [...new Set(list)].sort().join()
  const other = papers(ask.documents) !== papers(asked?.documents)
  if (!got || unsent || other) {
    const text = unsent
      ? `${paperName(ctx.def, unsent)} was not sent, so AI could not answer ${question}`
      : `there is no AI answer to ${question}`
    return single({ ...doubt(text), opinion: true })
  }
  const truth = got.answer === "yes" ? true : got.answer === "no" ? false : null
  const why = got.reason.trim().replace(/\.$/, "")
  const text =
    truth === null
      ? `AI was not sure about ${question}`
      : `AI answered ${got.answer} to ${question}`
  return single({
    truth,
    text: text + (why ? ` (${why})` : ""),
    refs: [],
    opinion: true,
  })
}

// ---------------------------------------------------------------- the answer
const verdictOf = (truth: Truth): Verdict =>
  truth === null ? "not_sure" : truth ? "pass" : "problem"

export function evaluate(
  def: WorkflowDefinition,
  input: EvaluationInput
): Evaluation {
  const { truth, facts } = evalExpr(def.formula, { def, input, row: null })
  const findings = new Map<string, Finding>()
  for (const wanted of [false, null, true]) {
    for (const f of facts.filter((x) => x.truth === wanted)) {
      const text = f.item
        ? `${f.item}: ${sentence(f.text, false)}`
        : sentence(f.text)
      if (findings.has(text)) continue
      findings.set(text, {
        verdict: verdictOf(wanted),
        text,
        refs: f.refs,
        ...(f.opinion ? { opinion: true } : {}),
      })
    }
  }
  const all = [...findings.values()]
  const verdict = verdictOf(truth)
  return {
    verdict,
    reason: verdict === "pass" ? "Every check passed." : all[0]!.text,
    findings: all,
  }
}

// ---------------------------------------------------------------- corrections
/** Puts in values typed by a person. Keys are "form.total" or "bill.items[0].qty". */
export function applyCorrections(
  readings: Readings,
  corrections: Record<string, string>,
  def: WorkflowDefinition
): Readings {
  const cells = { ...readings.cells }
  const tables = { ...readings.tables }
  for (const [key, text] of Object.entries(corrections)) {
    const field = declared(def, { field: key }, null)
    if (field) {
      cells[key] = corrected(cells[key], field.type, text)
      continue
    }
    const [, table = "", index = "", col = ""] =
      /^(.+)\[(\d+)\]\.(.+)$/.exec(key) ?? []
    const column = declared(def, { col }, table)
    const reading = tables[table]
    if (!column || !reading?.rows[Number(index)]) continue
    tables[table] = {
      ...reading,
      rows: reading.rows.map((row, i) =>
        i === Number(index)
          ? { ...row, [col]: corrected(row[col], column.type, text) }
          : row
      ),
    }
  }
  return { ...readings, cells, tables }
}

function corrected(
  before: Cell | undefined,
  type: FieldType,
  text: string
): Cell {
  const { status, value, source }: Cell = before ?? {
    status: "missing",
    value: null,
    source: null,
  }
  return {
    ...before,
    ...parseCell(type, "found", text),
    correctedBy: "person",
    original: before?.original ?? { status, value, source },
  }
}
