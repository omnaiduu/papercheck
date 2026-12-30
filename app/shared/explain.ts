/** Says in plain sentences what a formula checks, and makes up small example papers for it. */
import {
  asksNeeded,
  called,
  comparison,
  declared,
  describeCondition,
  fieldsUsed,
  isComparison,
  isThere,
  list,
  lower,
  matchesNeeded,
  opposite,
  paperName,
  placeOf,
  sentence,
  subject,
  walk,
  yesNo,
  type Step,
} from "./derive"
import { evalExpr, evaluate, valueOf, type Context } from "./engine"
import { dayNumber, dayToIso, formatValue, fromExact } from "./values"
import type {
  Cell,
  EvaluationInput,
  Expr,
  FieldType,
  TableField,
  ValueExpr,
  WorkedExample,
  WorkflowDefinition,
} from "./types"

/** The parts that must all hold. "Every row has A and B" is two parts. */
function clauses(e: Expr): Expr[] {
  if ("and" in e) return e.and.flatMap(clauses)
  if ("every" in e)
    return clauses(e.every.check).map((check) => ({
      every: { table: e.every.table, check },
    }))
  return [e]
}

export function explain(def: WorkflowDefinition): string[] {
  const parts = clauses(def.formula).map((e) => describeCondition(def, e, null))
  const rule =
    parts.length === 1
      ? [sentence(`the papers pass when this is true: ${parts[0]}`)]
      : [
          "The papers pass when all of these are true.",
          ...parts.map((p) => sentence(p)),
        ]
  return [
    ...rule,
    "If something that decides the answer cannot be read clearly, the answer is “not sure”.",
  ]
}

// ---------------------------------------------------------------- examples
/** A fixed day, so that the same rule always gives the same examples. */
const TODAY = "2026-06-01"
/** More rows than this would make an example unreadable. */
const MAX_ROWS = 8
const MAX_EXAMPLES = 5
/** Beside the good papers. */
const MAX_CASES = MAX_EXAMPLES - 1
type Plain = string | number | boolean

const USUAL: Record<FieldType, Plain> = {
  text: "Example",
  number: 5,
  money: 100,
  date: "2026-06-15",
  boolean: true,
}
const found = (value: Plain): Cell => ({
  status: "found",
  value,
  source: String(value),
})

export function examples(def: WorkflowDefinition): WorkedExample[] {
  const parts = clauses(def.formula)
  const start = usualPapers(def)
  const good = solve(def, start, parts, null)
  const all = statements(def, good)
  const results: WorkedExample[] = [
    {
      description: sentence(list([...all.values()])),
      verdict: evaluate(def, good).verdict,
    },
  ]
  const seen = new Set<string>()
  const variation = (input: EvaluationInput): WorkedExample | null => {
    const changed = [...statements(def, input)]
      .filter(([key, text]) => all.get(key) !== text)
      .map(([, text]) => text)
    const description = sentence(`the same, but ${list(changed)}`)
    if (!changed.length || seen.has(description)) return null
    seen.add(description)
    return { description, verdict: evaluate(def, input).verdict }
  }

  /** One part does not hold, and the others do. */
  const breaking = (part: Expr) =>
    cases(part).flatMap((broken) => {
      const others = parts.filter((p) => p !== part)
      const example = variation(solve(def, good, others, broken))
      return example ? [{ example, isCase: "if" in inRow(broken) }] : []
    })
  const broken = parts.flatMap(breaking)
  const problems = broken.filter((x) => x.example.verdict === "problem")
  const hidden = hideOne(good).flatMap((input) => variation(input) ?? [])
  // Each "if" first, because a good paper may never show it
  const picked = new Set(problems.filter((x) => x.isCase).slice(0, MAX_CASES))
  // The first and the last part of a rule are usually about different things
  for (const x of [...problems.slice(0, 1), ...problems.slice(-1)])
    if (picked.size < 2) picked.add(x)
  results.push(
    ...problems.filter((x) => picked.has(x)).map((x) => x.example),
    ...hidden.filter((x) => x.verdict === "not_sure").slice(0, 1)
  )
  if (results.length < 2)
    results.push(...[...broken.map((x) => x.example), ...hidden].slice(0, 1))
  return results.slice(0, MAX_EXAMPLES)
}

/** The condition itself, also when it is about every row of a table. */
const inRow = (e: Expr): Expr => ("every" in e ? inRow(e.every.check) : e)

/** The ways to break a part. An "if" inside the second half of another "if" is a case of its own. */
function cases(part: Expr): Expr[] {
  if ("every" in part)
    return cases(part.every.check).map((check) => ({
      every: { table: part.every.table, check },
    }))
  if (!("if" in part)) return [part]
  const [when, then] = part.if
  const inner = clauses(then)
    .filter((e) => "if" in inRow(e))
    .flatMap(cases)
  return [part, ...inner.map((e): Expr => ({ if: [when, e] }))]
}

/** One copy for each value or AI answer, with that one not known. */
function hideOne(input: EvaluationInput): EvaluationInput[] {
  const hide = (pick: (copy: EvaluationInput) => Cell) => {
    const copy = structuredClone(input)
    Object.assign(pick(copy), {
      status: "unreadable",
      value: null,
      source: null,
    })
    return copy
  }
  const { cells, tables } = input.readings
  return [
    ...Object.keys(cells).map((name) => hide((c) => c.readings.cells[name]!)),
    ...Object.entries(tables).flatMap(([name, { rows }]) =>
      Object.keys(rows[0] ?? {}).map((col) =>
        hide((c) => c.readings.tables[name]!.rows[0]![col]!)
      )
    ),
    ...input.answers.map((a) => ({
      ...input,
      answers: input.answers.map((x) =>
        x === a ? { ...x, answer: "not_sure" as const } : x
      ),
    })),
  ]
}

// ---------------------------------------------------------------- made-up papers
function usualPapers(def: WorkflowDefinition): EvaluationInput {
  const input: EvaluationInput = {
    today: TODAY,
    readings: { cells: {}, tables: {}, missingDocuments: [] },
    matches: matchesNeeded(def).map((m) => ({ ...m, pairs: [] })),
    answers: asksNeeded(def).map(({ id }) => ({
      id,
      answer: "yes",
      reason: "",
      evidence: "",
    })),
  }
  for (const f of fieldsUsed(def)) {
    if (f.type === "table")
      input.readings.tables[f.name] = { rows: [], complete: true }
    else input.readings.cells[f.name] = found(USUAL[f.type])
  }
  setRowCount(def, input, 1)
  return input
}

const usedTables = (def: WorkflowDefinition) =>
  fieldsUsed(def).filter((f): f is TableField => f.type === "table")

/** Gives every table the same number of rows, and matches row 1 with row 1 and so on. */
function setRowCount(
  def: WorkflowDefinition,
  input: EvaluationInput,
  n: number
) {
  for (const table of usedTables(def)) {
    const { rows } = input.readings.tables[table.name]!
    rows.length = Math.min(rows.length, n)
    for (let i = rows.length; i < n; i++)
      rows.push(
        Object.fromEntries(
          table.columns.map((c) => [
            c.name,
            found(
              c.name === table.itemColumn && c.type === "text"
                ? `Item ${"ABCDEFGH"[i]}`
                : USUAL[c.type]
            ),
          ])
        )
      )
  }
  for (const m of input.matches)
    m.pairs = Array.from({ length: n }, (_, from) => ({
      from,
      to: [from],
      sure: true,
    }))
}

/** There are many papers that fit a rule. These are the choices that lead to different ones. */
interface Way {
  /** Change the right side of a comparison instead of the left. */
  rightFirst: boolean
  /** Make a value that must differ smaller instead of bigger. */
  down: boolean
  /** Change the last part of a calculation instead of the first. */
  lastPart: boolean
}
interface Making extends Context {
  way: Way
}
const both = [false, true]
const WAYS: Way[] = both.flatMap((down) =>
  both.flatMap((lastPart) =>
    both.map((rightFirst) => ({ rightFirst, down, lastPart }))
  )
)

/**
 * Changes the papers until the `others` hold, and `broken` does not.
 * Of all ways it takes the one that looks most like real papers.
 * This is only a good guess: the verdict of an example always comes from evaluate().
 */
function solve(
  def: WorkflowDefinition,
  start: EvaluationInput,
  others: Expr[],
  broken: Expr | null
): EvaluationInput {
  let best = start
  let lowest = Infinity
  for (const way of WAYS) {
    const input = structuredClone(start)
    const ctx: Making = { def, input, row: null, way }
    // Setting one value can undo an earlier part, so go over them a few times
    for (let round = 0; round < 4; round++) {
      orderDates(ctx)
      if (broken) settle(broken, false, ctx)
      for (const part of others) settle(part, true, ctx)
    }
    if (broken) settle(broken, false, ctx)
    const holds = (e: Expr) => evalExpr(e, ctx).truth
    const cost =
      oddities(ctx) +
      (others.every((p) => holds(p) === true) ? 0 : 1_000_000) +
      (!broken || holds(broken) === false ? 0 : 10_000)
    if (cost < lowest) [best, lowest] = [input, cost]
    if (cost === 0) break
  }
  return best
}

/** The dates that a rule counts days between, first and last, for every row they are in. */
function periods(ctx: Context): [Cell, Cell][] {
  const found: [Cell, Cell][] = []
  walk(ctx.def.formula, null, (node, table) => {
    if (!("days" in node)) return
    const rows = table ? ctx.input.readings.tables[table]!.rows : [null]
    rows.forEach((_, index) => {
      const inRow = { ...ctx, row: table ? { table, index } : null }
      const [first, last] = node.days.map((v) => cellOf(v, inRow))
      if (first && last) found.push([first, last])
    })
  })
  return found
}
const daysIn = ([first, last]: [Cell, Cell]) =>
  (dayNumber(String(last.value)) ?? 0) - (dayNumber(String(first.value)) ?? 0)

/** Moves a last day that is before the first day to a few days after it. */
function orderDates(ctx: Context) {
  for (const period of periods(ctx))
    if (daysIn(period) < 0)
      Object.assign(period[1], found(shift(String(period[0].value), 4)!))
}

/** Counts what would look strange on a real paper: amounts below 0, parts of a day, a last day before the first. */
function oddities(ctx: Context): number {
  const { cells, tables } = ctx.input.readings
  const odd = (cell: Cell | undefined, type: FieldType) =>
    typeof cell?.value === "number" &&
    (cell.value < 0 || (type === "number" && !Number.isInteger(cell.value)))
  const values = fieldsUsed(ctx.def).flatMap((f) =>
    f.type === "table"
      ? tables[f.name]!.rows.flatMap((row) =>
          f.columns.map((c) => odd(row[c.name], c.type))
        )
      : [odd(cells[f.name], f.type)]
  )
  return [...values, ...periods(ctx).map((p) => daysIn(p) < 0)].filter(Boolean)
    .length
}

/** Changes the papers so that a condition is true or false. */
function settle(e: Expr, want: boolean, ctx: Making): void {
  if (evalExpr(e, ctx).truth === want) return
  const go = (x: Expr, w = want, c = ctx) => settle(x, w, c)
  if (isComparison(e)) {
    const compare = comparison(e)
    const op = want ? compare.op : opposite(compare.op)
    const [left, right] = compare.sides
    const { abs = 0, pct = 0 } = compare.allow ?? {}
    const size = plain(right, ctx)
    const allowed =
      abs + (typeof size === "number" ? Math.abs(size) * pct : 0) / 100
    const step = Math.floor(allowed) + 1
    const below = op === "lt" || (op === "ne" && ctx.way.down)
    const gap = below ? -step : op === "gt" || op === "ne" ? step : 0
    /** At most 2.5 days is shown as 2, and at least 2.5 as 3. */
    const whole = (v: ValueExpr, target: Plain | null, up: boolean) =>
      typeof target !== "number" || op === "eq" || !isCount(v, ctx)
        ? target
        : up
          ? Math.ceil(target)
          : Math.floor(target)
    const up = op === "gt" || op === "ge" || (op === "ne" && !below)
    const setLeft = () =>
      setTo(left, whole(left, shift(plain(right, ctx), gap), up), ctx)
    const setRight = () =>
      setTo(right, whole(right, shift(plain(left, ctx), -gap), !up), ctx)
    if (ctx.way.rightFirst) void (setRight() || setLeft())
    else void (setLeft() || setRight())
  } else if ("not" in e) go(e.not, !want)
  else if ("and" in e || "or" in e) {
    const parts = "and" in e ? e.and : e.or
    if ("and" in e === want) parts.forEach((x) => go(x))
    else go(parts[0]!)
  } else if ("if" in e) {
    go(e.if[0], true)
    go(e.if[1], want)
  } else if ("in" in e) {
    const [what, options] = e.in
    if ("const" in options && Array.isArray(options.const))
      setTo(what, shift(options.const[0]!, want ? 0 : 1), ctx)
  } else if ("contains" in e)
    setTo(e.contains[0], shift(plain(e.contains[1], ctx), want ? 0 : 1), ctx)
  else if ("present" in e) setThere(e.present, want, ctx)
  else if ("missing" in e) setThere(e.missing, !want, ctx)
  else if ("is_true" in e) setTo(e.is_true, want, ctx)
  else if ("every" in e || "some" in e) {
    const { table, check } = "every" in e ? e.every : e.some
    const rows = ctx.input.readings.tables[table]!.rows.length
    const all = "every" in e === want
    for (let index = 0; index < (all ? rows : 1); index++)
      go(check, want, { ...ctx, row: { table, index } })
  } else if ("has_match" in e) {
    const { row, input } = ctx
    const set = input.matches.find(
      (m) => m.from === row?.table && m.to === e.has_match.table
    )
    const pair = row && set?.pairs[row.index]
    if (pair) pair.to = want ? [row.index] : []
  } else if ("ask" in e) {
    const answer = ctx.input.answers.find((a) => a.id === e.ask.id)
    if (answer) answer.answer = want ? "yes" : "no"
  } else e satisfies never
}

/** A number of things or days, not an amount of money. */
const isCount = (v: ValueExpr, ctx: Context) =>
  "count" in v ||
  (("field" in v || "col" in v) &&
    declared(ctx.def, v, ctx.row?.table ?? null)?.type === "number")

function plain(v: ValueExpr, ctx: Context): Plain | null {
  const { value } = valueOf(v, ctx)
  switch (value?.kind) {
    case "number":
      return fromExact(value.n)
    case "date":
      return dayToIso(value.day)
    case "text":
      return value.text
    case "boolean":
      return value.yes
    default:
      return null
  }
}

/** A value that is `by` further. For text and yes/no: another value when `by` is not 0. */
function shift(value: Plain | null, by: number): Plain | null {
  if (value === null || by === 0) return value
  if (typeof value === "number") return value + by
  if (typeof value === "boolean") return !value
  const day = dayNumber(value)
  if (day === null) return "Something else"
  // Further than any date on a paper, and at some point no date at all
  return Math.abs(by) > 100_000 ? null : dayToIso(day + by)
}

function cellOf(ref: ValueExpr, ctx: Context): Cell | undefined {
  const { cells, tables } = ctx.input.readings
  if ("field" in ref) return cells[ref.field]
  if ("col" in ref && ctx.row)
    return tables[ctx.row.table]?.rows[ctx.row.index]?.[ref.col]
  return undefined
}
function setThere(
  ref: { field: string } | { col: string },
  there: boolean,
  ctx: Context
) {
  const cell = cellOf(ref, ctx)
  if (!cell) return
  const missing: Cell = { status: "missing", value: null, source: null }
  const type = declared(ctx.def, ref, ctx.row?.table ?? null)?.type ?? "text"
  Object.assign(cell, there ? found(USUAL[type]) : missing)
}

/** Changes the papers so that a value becomes `target`. False when it is fixed by the rule. */
function setTo(v: ValueExpr, target: Plain | null, ctx: Making): boolean {
  if (target === null) return false
  const cell = cellOf(v, ctx)
  if (cell) {
    const value =
      typeof target === "number" ? Number(target.toFixed(6)) : target
    Object.assign(cell, found(value))
    return true
  }
  if ("days" in v) {
    const [from, until] = v.days
    const days = Number(target)
    return (
      setTo(until, shift(plain(from, ctx), days), ctx) ||
      setTo(from, shift(plain(until, ctx), -days), ctx)
    )
  }
  if ("matched" in v) {
    const { table, col } = v.matched
    const { row, input } = ctx
    const set = input.matches.find(
      (m) => m.from === row?.table && m.to === table
    )
    const index = row ? set?.pairs[row.index]?.to[0] : undefined
    return (
      index !== undefined &&
      setTo({ col }, target, { ...ctx, row: { table, index } })
    )
  }
  if (typeof target !== "number") return false

  const n = (x: ValueExpr, c = ctx) => Number(plain(x, c) ?? 0)
  const inTurn = <T>(xs: T[]) => (ctx.way.lastPart ? xs.toReversed() : xs)
  /** Changes one part that can change, so that all parts together give the target. */
  const setOne = (parts: ValueExpr[], need: (rest: number[]) => number) =>
    inTurn(parts).some((part) =>
      setTo(part, need(parts.filter((x) => x !== part).map((x) => n(x))), ctx)
    )
  const add = (a: number, b: number) => a + b
  if ("add" in v) {
    // When the other parts are already too much, all parts share the target
    const share = Math.floor(target / v.add.length)
    if (target >= 0 && v.add.some((x) => target < n(v) - n(x)))
      v.add.forEach((x) => setTo(x, share, ctx))
    return setOne(v.add, (rest) => target - rest.reduce(add, 0))
  }
  if ("mul" in v)
    return setOne(
      v.mul,
      (rest) => target / (rest.reduce((a, b) => a * b, 1) || 1)
    )
  if ("sub" in v)
    return inTurn([0, 1] as const).some((i) =>
      i === 0
        ? setTo(v.sub[0], target + n(v.sub[1]), ctx)
        : setTo(v.sub[1], n(v.sub[0]) - target, ctx)
    )
  if ("div" in v)
    return inTurn([0, 1] as const).some((i) =>
      i === 0
        ? setTo(v.div[0], target * n(v.div[1]), ctx)
        : setTo(v.div[1], n(v.div[0]) / (target || 1), ctx)
    )
  if ("min" in v || "max" in v)
    return ("min" in v ? v.min : v.max)
      .map((x) => setTo(x, target, ctx))
      .includes(true)
  if ("taken_off" in v) return target >= 0 && setTo(v.taken_off, target, ctx)
  if ("sum" in v) {
    const { table, col, where } = v.sum
    const inRow = { ...ctx, row: { table, index: 0 } }
    if (where) settle(where, true, inRow)
    return setTo({ col }, target - n(v) + n({ col }, inRow), inRow)
  }
  if ("count" in v) {
    const { table, where } = v.count
    const rows = ctx.input.readings.tables[table]!.rows.length
    if (!Number.isInteger(target) || target < 0 || target > MAX_ROWS)
      return false
    if (!where && target < 1) return false
    if (!where || target > rows) setRowCount(ctx.def, ctx.input, target)
    if (where)
      for (let index = 0; index < Math.max(rows, target); index++)
        settle(where, index < target, { ...ctx, row: { table, index } })
    return true
  }
  // Fixed by the rule, or not on these papers
  v satisfies Step<"const" | "today" | "field" | "col">
  return false
}

// ---------------------------------------------------------------- putting papers into words
const cannotRead = (description: string) => {
  const name = subject(description)
  return name.startsWith("whether ")
    ? `it cannot be read ${name}`
    : `${name} cannot be read`
}

/** One short statement for each value, table, missing match and AI answer. */
function statements(
  def: WorkflowDefinition,
  input: EvaluationInput
): Map<string, string> {
  const { cells, tables } = input.readings
  const said = new Map<string, string>()
  if (JSON.stringify(def.formula).includes('"today":true'))
    said.set("today", `today is ${formatValue(TODAY, "date")}`)

  for (const f of fieldsUsed(def)) {
    if (f.type !== "table") {
      const { status, value } = cells[f.name]!
      let text = `${called(f.description)} is ${formatValue(value, f.type)}`
      if (status === "missing") text = isThere(f.description, false)
      else if (status !== "found") text = cannotRead(f.description)
      else if (typeof value === "boolean") text = yesNo(f.description, value)
      said.set(f.name, text)
      continue
    }
    const rows = tables[f.name]!.rows.map((row, i) => {
      const values = f.columns
        .filter((c) => c.name !== f.itemColumn)
        .map((c) => {
          const { status, value } = row[c.name]!
          const name = lower(c.description)
          if (status === "found") return `${name} ${formatValue(value, c.type)}`
          return status === "missing" ? `no ${name}` : `${name} cannot be read`
        })
      return `${rowName(f, row, i)}${values.length ? ` (${values.join(", ")})` : ""}`
    })
    said.set(f.name, `${paperName(def, f.name)} lists ${list(rows)}`)
  }

  for (const { from, to, pairs } of input.matches)
    for (const p of pairs.filter((x) => x.to.length === 0)) {
      const table = usedTables(def).find((t) => t.name === from)!
      const name = rowName(table, tables[from]!.rows[p.from]!, p.from)
      said.set(
        `${from} ${to} ${p.from}`,
        `${name} is not ${placeOf(def, to, from)}`
      )
    }

  for (const { id, question } of asksNeeded(def)) {
    const answer = input.answers.find((a) => a.id === id)?.answer
    said.set(
      `ask ${id}`,
      answer === "not_sure"
        ? `AI is not sure about “${question}”`
        : `AI answers ${answer} to “${question}”`
    )
  }
  return said
}

function rowName(table: TableField, row: Record<string, Cell>, index: number) {
  const item = table.itemColumn && row[table.itemColumn]
  if (!item) return `row ${index + 1}`
  return item.status === "found"
    ? String(item.value)
    : "an item whose name cannot be read"
}
