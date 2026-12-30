/** What can be worked out from a formula alone: the fields, matches and questions it needs, and its wording. */
import { formatValue } from "./values"
import type {
  AskAnswer,
  CompareOp,
  Expr,
  Field,
  FieldType,
  ScalarField,
  TableField,
  Tolerance,
  ValueExpr,
  WorkflowDefinition,
} from "./types"

type Def = WorkflowDefinition
/** The table whose rows are being checked, or null outside a table. */
type Row = string | null
type Ref = { field: string } | { col: string }
type Ask = Extract<Expr, { ask: unknown }>["ask"]

type KeyOf<T> = T extends unknown ? keyof T : never
export type ValueOp = KeyOf<ValueExpr>
export type ConditionOp = Exclude<KeyOf<Expr>, "allow">
/**
 * The steps with one of these operations. Every long "if" over the operations ends with `satisfies never`,
 * or with `satisfies Step<...>` that names what needs nothing there. So an operation added to
 * types.ts does not compile until each of those places says what it does.
 */
export type Step<Op extends ValueOp | ConditionOp> = Op extends unknown
  ? Extract<Expr | ValueExpr, Record<Op, unknown>>
  : never

export const COMPARE_OPS = Object.keys({
  eq: true,
  ne: true,
  lt: true,
  le: true,
  gt: true,
  ge: true,
} satisfies Record<CompareOp, true>) as CompareOp[]
type Comparison = {
  op: CompareOp
  sides: [ValueExpr, ValueExpr]
  allow?: Tolerance
}
/** Reads any of the six comparisons in the same way, or gives null for another operation. */
export function comparison(e: Step<CompareOp>): Comparison
export function comparison(e: Expr): Comparison | null
export function comparison(e: Expr): Comparison | null {
  const op = COMPARE_OPS.find((o) => o in e)
  if (!op) return null
  const sides = (e as Record<string, unknown>)[op] as Comparison["sides"]
  return { op, sides, allow: (e as { allow?: Tolerance }).allow }
}
export const isComparison = (e: Expr): e is Step<CompareOp> =>
  COMPARE_OPS.some((o) => o in e)

// ---------------------------------------------------------------- looking things up
export const documentOf = (fieldName: string) => fieldName.split(".")[0]!

export function tableOf(def: Def, name: string): TableField | undefined {
  const field = def.fields.find((f) => f.name === name)
  return field?.type === "table" ? field : undefined
}
/** The declaration of a single field, or of a column of the current row. */
export function declared(def: Def, ref: Ref, row: Row) {
  if ("col" in ref)
    return row === null
      ? undefined
      : tableOf(def, row)?.columns.find((c) => c.name === ref.col)
  return def.fields.find(
    (f): f is ScalarField => f.name === ref.field && f.type !== "table"
  )
}

export type Kind = "number" | "date" | "text" | "boolean" | "list"
export const kindOfType = (type: FieldType): Kind =>
  type === "money" ? "number" : type
/** What a value is, or null when it names something that does not exist. */
export function kindOf(def: Def, v: ValueExpr, row: Row): Kind | null {
  if ("const" in v) {
    if (Array.isArray(v.const)) return "list"
    return typeof v.const === "string"
      ? "text"
      : (typeof v.const as "number" | "boolean")
  }
  if ("today" in v) return "date"
  let type: FieldType | undefined
  if ("field" in v || "col" in v) type = declared(def, v, row)?.type
  else if ("matched" in v)
    type = declared(def, { col: v.matched.col }, v.matched.table)?.type
  else {
    v satisfies Step<
      | ("days" | "add" | "sub" | "mul" | "div" | "min" | "max")
      | ("taken_off" | "sum" | "count")
    >
    return "number"
  }
  return type ? kindOfType(type) : null
}

// ---------------------------------------------------------------- what a formula needs
type Node = Expr | ValueExpr

/** Whether an operation holds other steps for the same row. Those that go through a table are in `children`. */
const HOLDS_STEPS: Record<ValueOp | ConditionOp, boolean> = {
  not: true,
  and: true,
  or: true,
  if: true,
  days: true,
  add: true,
  sub: true,
  mul: true,
  div: true,
  min: true,
  max: true,
  taken_off: true,
  in: true,
  contains: true,
  eq: true,
  ne: true,
  lt: true,
  le: true,
  gt: true,
  ge: true,
  every: false,
  some: false,
  sum: false,
  count: false,
  const: false,
  field: false,
  col: false,
  today: false,
  matched: false,
  present: false,
  missing: false,
  is_true: false,
  has_match: false,
  ask: false,
}
const HOLDERS = Object.entries(HOLDS_STEPS).flatMap(([op, holds]) =>
  holds ? [op] : []
)

function children(node: Node, row: Row): [Node, Row][] {
  if ("every" in node) return [[node.every.check, node.every.table]]
  if ("some" in node) return [[node.some.check, node.some.table]]
  const total =
    "sum" in node ? node.sum : "count" in node ? node.count : undefined
  if (total) return total.where ? [[total.where, total.table]] : []
  for (const op of HOLDERS) {
    const inner = (node as Record<string, unknown>)[op] as
      Node | Node[] | undefined
    if (inner) return [inner].flat().map((n) => [n, row])
  }
  return []
}
export function walk(
  node: Node,
  row: Row,
  see: (node: Node, row: Row) => void
) {
  see(node, row)
  for (const [child, childRow] of children(node, row))
    walk(child, childRow, see)
}

export function fieldsUsed(def: Def): Field[] {
  /** Field name to the columns that are used. Empty for a single field. */
  const used = new Map<string, Set<string>>()
  const use = (name: string, col?: string) => {
    if (!used.has(name)) used.set(name, new Set())
    if (col !== undefined) used.get(name)!.add(col)
  }
  const useRef = (ref: Ref, row: Row) => {
    if ("field" in ref) use(ref.field)
    else if (row !== null) use(row, ref.col)
  }
  walk(def.formula, null, (n, row) => {
    if ("field" in n || "col" in n) useRef(n, row)
    else if ("present" in n) useRef(n.present, row)
    else if ("missing" in n) useRef(n.missing, row)
    else if ("is_true" in n) useRef(n.is_true, row)
    else if ("every" in n) use(n.every.table)
    else if ("some" in n) use(n.some.table)
    else if ("count" in n) use(n.count.table)
    else if ("sum" in n) use(n.sum.table, n.sum.col)
    else if ("matched" in n) use(n.matched.table, n.matched.col)
    else if ("has_match" in n) use(n.has_match.table)
    // These name nothing on the papers themselves. The steps inside them are seen on their own
    else
      n satisfies Step<
        | ("const" | "today" | "days" | "add" | "sub" | "mul" | "div")
        | ("min" | "max" | "taken_off" | "and" | "or" | "not" | "if")
        | ("in" | "contains")
        | (CompareOp | "ask")
      >
  })
  return def.fields.flatMap((f): Field[] => {
    const cols = used.get(f.name)
    if (!cols) return []
    if (f.type !== "table") return [f]
    // The item column is always read: findings name the item
    const columns = f.columns.filter(
      (c) => cols.has(c.name) || c.name === f.itemColumn
    )
    return [{ ...f, columns: columns.length ? columns : f.columns }]
  })
}

export function matchesNeeded(def: Def): { from: string; to: string }[] {
  const found = new Map<string, { from: string; to: string }>()
  walk(def.formula, null, (n, from) => {
    const to =
      "matched" in n
        ? n.matched.table
        : "has_match" in n
          ? n.has_match.table
          : null
    if (from !== null && to !== null) found.set(`${from} ${to}`, { from, to })
  })
  return [...found.values()]
}

export function asksNeeded(def: Def): Ask[] {
  const found = new Map<AskAnswer["id"], Ask>()
  walk(def.formula, null, (n) => {
    if ("ask" in n) found.set(n.ask.id, n.ask)
  })
  return [...found.values()]
}

// ---------------------------------------------------------------- wording: names
/** An amount that is only known by the words printed beside it is called by those words. */
const BESIDE = /^the amount printed beside the words "(.*)"$/
export const called = (description: string) => {
  const label = BESIDE.exec(description)?.[1]
  return label === undefined ? lower(description) : `“${label}”`
}
/** For the middle of a sentence: "Leave form" becomes "leave form", "HR form" stays. */
export const lower = (text: string) => {
  const t = text.trim().replace(/\.$/, "")
  return /^\p{Lu}\p{Ll}/u.test(t) ? t[0]!.toLowerCase() + t.slice(1) : t
}
export const sentence = (text: string, capital = true) => {
  const t = text.trim()
  const start = capital ? t.charAt(0).toUpperCase() : t.charAt(0)
  return start + t.slice(1) + (/[.!?]”?$/.test(t) ? "" : ".")
}
export const list = (parts: string[], word = "and") =>
  parts.length < 2
    ? parts.join("")
    : `${parts.slice(0, -1).join(", ")} ${word} ${parts.at(-1)}`

export function paperName(def: Def, fieldName: string): string {
  const key = documentOf(fieldName)
  const doc = def.documents.find((d) => d.key === key)
  return doc ? `the ${lower(doc.label)}` : "a paper"
}
/** Descriptions of tables often go on after a comma: "Money spent, one row per voucher". */
export const tableName = (def: Def, table: string) =>
  lower(tableOf(def, table)?.description.split(/[,;(]/)[0] ?? "a table")

const DONE =
  /^items (ordered|billed|invoiced|delivered|received|shipped|supplied|packed|quoted|requested|claimed|returned)$/
/** One row in words. "Items billed" is a list of billed items; other names are too free to turn around. */
const everyRow = (def: Def, table: string) => {
  const name = tableName(def, table)
  const done = DONE.exec(name)?.[1]
  return done ? `every ${done} item` : `every row in ${name}`
}

/** Where a matching row is looked for, seen from a row of another table. */
export const placeOf = (def: Def, table: string, from: Row) =>
  from !== null && documentOf(from) === documentOf(table)
    ? `in ${tableName(def, table)}`
    : `on ${paperName(def, table)}`

/** A description that is itself a statement, such as "Manager signature is there". */
const STATEMENT = / (is|are|was|were) (\S+)$/
export const subject = (description: string) =>
  !BESIDE.test(description) && STATEMENT.test(description)
    ? `whether ${lower(description)}`
    : called(description)
export const yesNo = (description: string, yes: boolean) => {
  const d = lower(description)
  if (!STATEMENT.test(d)) return `${d} is “${yes ? "yes" : "no"}”`
  return yes ? d : d.replace(STATEMENT, " $1 not $2")
}
export const isThere = (description: string, there: boolean) =>
  BESIDE.test(description)
    ? `${called(description)} is ${there ? "" : "not "}printed`
    : STATEMENT.test(description)
      ? `it is ${there ? "" : "not "}shown ${subject(description)}`
      : `${lower(description)} is ${there ? "there" : "missing"}`

// ---------------------------------------------------------------- wording: values
/** Values in several words, which need a comma or brackets next to other words. */
function isLong(v: ValueExpr): boolean {
  if ("sum" in v) return v.sum.where !== undefined
  if ("count" in v) return v.count.where !== undefined
  if ("const" in v || "field" in v || "col" in v) return false
  if ("today" in v || "matched" in v) return false
  v satisfies Step<
    "days" | "add" | "sub" | "mul" | "div" | "min" | "max" | "taken_off"
  >
  return true
}

export function describeValue(def: Def, v: ValueExpr, row: Row): string {
  const say = (x: ValueExpr) => describeValue(def, x, row)
  /** "a plus 1, minus 2" but "2 minus (a plus 1)" */
  const part = (x: ValueExpr, i: number) => {
    if (!isLong(x)) return say(x)
    return i === 0 ? `${say(x)},` : `(${say(x)})`
  }
  const inList = (x: ValueExpr) => (isLong(x) ? `(${say(x)})` : say(x))
  const where = (table: string, e?: Expr) =>
    e ? ` where ${describeCondition(def, e, table)}` : ""

  if ("const" in v) {
    if (Array.isArray(v.const)) return list(v.const, "or")
    return formatValue(v.const, typeof v.const === "string" ? "date" : "number")
  }
  if ("field" in v || "col" in v)
    return called(declared(def, v, row)?.description ?? "a value")
  if ("today" in v) return "today"
  if ("days" in v)
    return `the number of days from ${say(v.days[0])} to ${say(v.days[1])}`
  if ("add" in v) return v.add.map(part).join(" plus ")
  if ("sub" in v)
    return v.sub
      .map((x, i) => {
        // "a minus “MEMBER SAVE”" is read as taking it off, so the sign needs no words
        const off = i > 0 && "taken_off" in x ? x.taken_off : null
        const ref = off && ("field" in off || "col" in off) ? off : null
        const description = ref && declared(def, ref, row)?.description
        return description && BESIDE.test(description)
          ? called(description)
          : part(x, i)
      })
      .join(" minus ")
  if ("mul" in v) {
    // "2 × rent", also when the rule says rent times 2: the order changes nothing
    const fixed = v.mul.filter((x) => "const" in x)
    const read = v.mul.filter((x) => !("const" in x))
    return [...fixed, ...read].map(inList).join(" × ")
  }
  if ("div" in v) return v.div.map(part).join(" divided by ")
  if ("min" in v) return `the smallest of ${list(v.min.map(inList))}`
  if ("max" in v) return `the largest of ${list(v.max.map(inList))}`
  if ("taken_off" in v) return `${inList(v.taken_off)} without its sign`
  if ("sum" in v) {
    const { table, col } = v.sum
    const column = describeValue(def, { col }, table)
    return `the total of the ${column} column ${placeOf(def, table, null)}${where(table, v.sum.where)}`
  }
  if ("count" in v) {
    const { table } = v.count
    return `the number of rows in ${tableName(def, table)}${where(table, v.count.where)}`
  }
  if ("matched" in v) {
    const { table, col } = v.matched
    return `${describeValue(def, { col }, table)} ${placeOf(def, table, row)}`
  }
  v satisfies never
  return "a value"
}

// ---------------------------------------------------------------- wording: conditions
const OPPOSITE: Record<CompareOp, CompareOp> = {
  eq: "ne",
  ne: "eq",
  lt: "ge",
  ge: "lt",
  gt: "le",
  le: "gt",
}
export const opposite = (op: CompareOp) => OPPOSITE[op]

const NUMBER_WORDS: Record<CompareOp, string> = {
  eq: "is equal to",
  ne: "is different from",
  lt: "is less than",
  le: "is not more than",
  gt: "is more than",
  ge: "is not less than",
}
const DATE_WORDS: Record<CompareOp, string> = {
  eq: "is the same day as",
  ne: "is a different day than",
  lt: "is before",
  le: "is on or before",
  gt: "is after",
  ge: "is on or after",
}

export function describeTolerance(allow: Tolerance, dates = false): string {
  const unit = dates ? (allow.abs === 1 ? " day" : " days") : ""
  return list(
    [
      ...(allow.abs ? [formatValue(allow.abs, "number") + unit] : []),
      ...(allow.pct ? [`${formatValue(allow.pct, "number")}%`] : []),
    ],
    "plus"
  )
}

/** A condition in words, or its opposite when `no` is set. */
export function describeCondition(
  def: Def,
  e: Expr,
  row: Row,
  no = false
): string {
  const say = (x: Expr, opposite = false) =>
    describeCondition(def, x, row, opposite)
  const value = (v: ValueExpr) => describeValue(def, v, row)
  const about = (ref: Ref) => declared(def, ref, row)?.description ?? "a value"
  /** Brackets around whatever could swallow the "and" or "or" that comes after it. */
  const isWide = (x: Expr): boolean => {
    if ("not" in x) return isWide(x.not)
    if ("and" in x) return x.and.length > 1 || isWide(x.and[0]!)
    if ("or" in x) return x.or.length > 1 || isWide(x.or[0]!)
    if ("if" in x || "every" in x || "some" in x) return true
    x satisfies Step<
      | (CompareOp | "in" | "contains" | "present" | "missing")
      | ("is_true" | "has_match" | "ask")
    >
    return false
  }
  const part = (x: Expr) => (isWide(x) ? `(${say(x)})` : say(x))

  if ("not" in e) return say(e.not, !no)
  if ("and" in e || "or" in e || "if" in e) {
    if (no) return `it is not true that ${part(e)}`
    if ("and" in e) return list(e.and.map(part))
    if ("or" in e) return list(e.or.map(part), "or")
    return `if ${part(e.if[0])}, then ${part(e.if[1])}`
  }

  if (isComparison(e)) {
    const { op, sides, allow } = comparison(e)
    const kinds = sides.map((v) => kindOf(def, v, row))
    const dates = kinds.includes("date")
    const margin = allow && describeTolerance(allow, dates)
    // "Not at most 100, with 5 allowed" means above 105: more than 100, by more than 5
    const beyond = margin && (no ? op !== "ne" : op === "ne")
    const strict = op === "lt" || op === "gt"
    let used = no ? opposite(op) : op
    if (beyond && strict) used = op === "lt" ? "gt" : "lt"
    let words = (dates ? DATE_WORDS : NUMBER_WORDS)[used]
    if (used === "eq" && !dates && !kinds.includes("number"))
      words = "is the same as"
    const text = `${value(sides[0])} ${words} ${value(sides[1])}`
    if (!margin) return text
    if (beyond)
      return `${text}, by ${strict ? "at least" : "more than"} ${margin}`
    // "Less than 100, with 5 allowed" is true below 105, and not at 105 itself
    const most = strict ? "less than" : "up to"
    return `${text} (a difference of ${most} ${margin} is allowed)`
  }

  if ("in" in e)
    return `${value(e.in[0])} is ${no ? "not " : ""}${value(e.in[1])}`
  if ("contains" in e)
    return `${value(e.contains[0])} ${no ? "does not contain" : "contains"} “${value(e.contains[1])}”`
  if ("present" in e) return isThere(about(e.present), !no)
  if ("missing" in e) return isThere(about(e.missing), no)
  if ("is_true" in e) return yesNo(about(e.is_true), !no)
  if ("every" in e) {
    const { table, check } = e.every
    if (no)
      return `there is a row in ${tableName(def, table)} where ${describeCondition(def, check, table, true)}`
    if ("has_match" in check && DONE.test(tableName(def, table)))
      return `${everyRow(def, table)} is also ${placeOf(def, check.has_match.table, table)}`
    return `for ${everyRow(def, table)}, ${describeCondition(def, check, table)}`
  }
  if ("some" in e) {
    const { table, check } = e.some
    return `there is ${no ? "no" : "at least one"} row in ${tableName(def, table)} where ${describeCondition(def, check, table)}`
  }
  if ("has_match" in e)
    return `the item is ${no ? "not" : "also"} ${placeOf(def, e.has_match.table, row)}`
  if ("ask" in e)
    return `AI answers ${no ? "no" : "yes"} to “${e.ask.question}”`
  e satisfies never
  return "an unknown check holds"
}
