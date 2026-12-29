/** Checks a workflow that a model or a person wrote, before anything uses it. Errors are plain sentences. */
import { z } from "zod"
import {
  asksNeeded,
  comparison,
  declared,
  fieldsUsed,
  kindOf,
  tableOf,
  type ConditionOp,
  type Kind,
  type ValueOp,
} from "./derive"
import { dayNumber } from "./values"
import type {
  ActionType,
  CompareOp,
  Expr,
  ValueExpr,
  WorkflowDefinition,
} from "./types"

// ---------------------------------------------------------------- everything around the formula
const text = z.string().refine((s) => s.trim() !== "", "must not be empty")
const type = z.enum(["text", "number", "money", "date", "boolean"])
const name = z
  .string()
  .regex(/^[a-z]\w*$/i, "may only have letters, digits and _")
const fieldName = z
  .string()
  .regex(
    /^[a-z][a-z0-9_]*\.[a-z]\w*$/i,
    'must be written as "paper.name", such as "form.total"'
  )

const shape = z.object({
  name: text,
  sentence: text,
  documents: z
    .array(
      z.object({
        key: z
          .string()
          .regex(
            /^[a-z][a-z0-9_]*$/,
            "may only have small letters, digits and _"
          ),
        label: text,
        description: z.string(),
      })
    )
    .min(1, "needs at least one paper"),
  fields: z.array(
    z.union([
      z.object({
        name: fieldName,
        type: z.literal("table"),
        description: text,
        columns: z
          .array(z.object({ name, type, description: text }))
          .min(1, "needs at least one column"),
        itemColumn: z.string().optional(),
      }),
      z.object({ name: fieldName, type, description: text }),
    ])
  ),
  formula: z.unknown(),
  actions: z.array(
    z.object({
      id: text,
      when: z
        .array(z.enum(["pass", "problem", "not_sure"]))
        .min(1, "needs at least one answer to act on"),
      type: z.enum(["email", "webhook", "workflow"]),
      target: z.string(),
      name: z.string().optional(),
      subject: z.string().optional(),
      body: z.string().optional(),
    })
  ),
})

export function validateDefinition(
  input: unknown
):
  | { ok: true; definition: WorkflowDefinition }
  | { ok: false; errors: string[] } {
  const parsed = shape.safeParse(input)
  if (!parsed.success)
    return { ok: false, errors: parsed.error.issues.flatMap(issueText) }
  // The formula is still unchecked. checkFormula comes before anything that reads it.
  const def = parsed.data as WorkflowDefinition
  const errors = [...checkNames(def), ...checkActions(def)]
  if (errors.length === 0) errors.push(...checkFormula(def))
  return errors.length ? { ok: false, errors } : { ok: true, definition: def }
}

/** A field that fits neither shape gives the errors of the shape that was meant. */
function issueText(issue: z.core.$ZodIssue): string[] {
  if (issue.code === "invalid_union") {
    const [table = [], field = []] = issue.errors
    const meant = table.some((i) => i.path[0] === "type") ? field : table
    return meant.flatMap((i) =>
      issueText({ ...i, path: [...issue.path, ...i.path] })
    )
  }
  return [`${issue.path.join(".") || "The workflow"}: ${issue.message}.`]
}

const repeated = (names: string[]) =>
  new Set(names.filter((n, i) => names.indexOf(n) !== i))

function checkNames(def: WorkflowDefinition): string[] {
  const errors: string[] = []
  const once = (what: string, names: string[]) => {
    for (const n of repeated(names))
      errors.push(`${what} "${n}" is there twice.`)
  }
  const papers = def.documents.map((d) => d.key)
  once("The paper", papers)
  once(
    "The field",
    def.fields.map((f) => f.name)
  )
  once(
    "The action",
    def.actions.map((a) => a.id)
  )
  for (const f of def.fields) {
    if (!papers.includes(f.name.split(".")[0]!))
      errors.push(
        `The field "${f.name}" belongs to a paper that is not listed.`
      )
    if (f.type !== "table") continue
    const columns = f.columns.map((c) => c.name)
    once(`In "${f.name}", the column`, columns)
    if (f.itemColumn !== undefined && !columns.includes(f.itemColumn))
      errors.push(
        `"${f.name}" has no column "${f.itemColumn}" to name the item.`
      )
  }
  return errors
}

// ---------------------------------------------------------------- actions
function checkActions(def: WorkflowDefinition): string[] {
  return def.actions.flatMap(({ id, type, target }) => {
    const [isOk, needs] = TARGETS[type]
    return isOk(target) ? [] : [`The action "${id}" needs ${needs}.`]
  })
}

const isEmailAddress = (target: string) =>
  /^[^\s@<>()[\],;:"\\]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(target)

function isWebhookAddress(target: string): boolean {
  if (/\s/.test(target) || !URL.canParse(target)) return false
  // The parsed host is used, because 2130706433 and 0x7f.1 are also ways to write 127.0.0.1
  const { protocol, hostname, port, username, password } = new URL(target)
  const host = hostname.replace(/\.$/, "")
  return (
    protocol === "https:" &&
    port === "" &&
    !username &&
    !password &&
    host.includes(".") &&
    !/^[\d.]+$/.test(host) &&
    !host.startsWith("[") &&
    !/\.(local|localhost|internal)$/.test(host)
  )
}

const TARGETS: Record<
  ActionType,
  [isOk: (target: string) => boolean, needs: string]
> = {
  email: [isEmailAddress, "one email address"],
  webhook: [
    isWebhookAddress,
    "a public https address, without a port, a password or an IP address",
  ],
  // Whether it exists is known only to the server
  workflow: [(id) => /^[\w-]{1,64}$/.test(id), "the id of a workflow"],
}

// ---------------------------------------------------------------- the formula
/** Deeper than any real rule. Keeps every later walk through the formula safe. */
const MAX_DEPTH = 30
type Row = string | null

const isObject = (x: unknown): x is Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x)

function checkFormula(def: WorkflowDefinition): string[] {
  const errors: string[] = []
  const fail = (message: string) => void errors.push(message)

  /** Gives the one operation of a step, or null after reporting what is wrong. */
  function operation(node: unknown, depth: number): [string, unknown] | null {
    if (depth > MAX_DEPTH)
      fail("The formula has too many steps inside each other.")
    else if (!isObject(node))
      fail(
        `A step of the formula must be an operation, not ${JSON.stringify(node) ?? "nothing"}.`
      )
    else {
      const names = Object.keys(node).filter((k) => k !== "allow")
      if (names.length === 1) return [names[0]!, node[names[0]!]]
      fail(
        names.length
          ? `One step of the formula has several operations: ${names.join(", ")}.`
          : "A step of the formula is empty."
      )
    }
    return null
  }

  function several(op: string, arg: unknown, count?: number): unknown[] {
    if (Array.isArray(arg) && (count ? arg.length === count : arg.length > 0))
      return arg
    fail(`"${op}" needs ${count ? `exactly ${count}` : "at least one"} inside.`)
    return []
  }

  function table(op: string, arg: unknown): string | null {
    const wanted = isObject(arg) ? arg.table : undefined
    if (typeof wanted === "string" && tableOf(def, wanted)) return wanted
    fail(`"${op}" uses the table "${String(wanted)}", which is not listed.`)
    return null
  }
  function column(inTable: string, col: unknown): Kind | null {
    const kind = typeof col === "string" ? kindOf(def, { col }, inTable) : null
    if (!kind) fail(`The table "${inTable}" has no column "${String(col)}".`)
    return kind
  }

  /** Both tables of a match need a column that names the item. */
  function match(op: string, arg: unknown, row: Row): string | null {
    if (row === null) {
      fail(`"${op}" only works inside the rows of a table.`)
      return null
    }
    const other = table(op, arg)
    if (other === null) return null
    for (const t of [row, other])
      if (!tableOf(def, t)!.itemColumn)
        fail(`"${op}" needs an item column in the table "${t}".`)
    return other
  }

  /** A single field, or a column of the current row. */
  function ref(arg: unknown, row: Row): Kind | null {
    if (isObject(arg) && typeof arg.field === "string") {
      const field = declared(def, { field: arg.field }, null)
      if (field) return kindOf(def, { field: arg.field }, null)
      fail(
        tableOf(def, arg.field)
          ? `"${arg.field}" is a table, not a single value.`
          : `The field "${arg.field}" is not listed.`
      )
    } else if (isObject(arg) && typeof arg.col === "string") {
      if (row !== null) return column(row, arg.col)
      fail(`The column "${arg.col}" is used outside the rows of a table.`)
    } else fail("A field or a column is needed here.")
    return null
  }

  function numbers(op: string, args: unknown[], row: Row, depth: number) {
    for (const arg of args) {
      const kind = value(arg, row, depth + 1)
      if (kind && kind !== "number") fail(`"${op}" only works with numbers.`)
    }
  }

  /** Reports what is wrong in a value. Gives its kind, or null when it has none. */
  function value(node: unknown, row: Row, depth: number): Kind | null {
    const found = operation(node, depth)
    if (!found) return null
    const [op, arg] = found
    // Anything can stand here. The type only makes sure that no known operation is forgotten below
    const known = op as ValueOp
    switch (known) {
      case "const": {
        const ok =
          typeof arg === "string" ||
          typeof arg === "boolean" ||
          Number.isFinite(arg) ||
          (Array.isArray(arg) &&
            arg.length > 0 &&
            arg.every((x) => typeof x === "string"))
        if (!ok)
          fail(
            "A fixed value must be text, a number, yes/no or a list of texts."
          )
        return ok ? kindOf(def, node as ValueExpr, row) : null
      }
      case "field":
      case "col":
        return ref(node, row)
      case "today":
        if (arg !== true) fail('"today" must be written as { today: true }.')
        return "date"
      case "days":
        for (const part of several(op, arg, 2))
          if (!isDate(part, value(part, row, depth + 1)))
            fail('"days" needs two dates.')
        return "number"
      case "sub":
      case "div":
        numbers(op, several(op, arg, 2), row, depth)
        return "number"
      case "add":
      case "mul":
      case "min":
      case "max":
        numbers(op, several(op, arg), row, depth)
        return "number"
      case "sum":
      case "count": {
        const t = table(op, arg)
        if (t === null) return "number"
        const { col, where } = arg as { col?: unknown; where?: unknown }
        if (op === "sum") {
          const kind = column(t, col)
          if (kind && kind !== "number")
            fail(
              `"sum" needs a column with numbers, and "${String(col)}" is not one.`
            )
        }
        if (where !== undefined) condition(where, t, depth + 1)
        return "number"
      }
      case "matched": {
        const other = match(op, arg, row)
        return other === null
          ? null
          : column(other, (arg as { col?: unknown }).col)
      }
      default:
        known satisfies never
        fail(`"${op}" is not a known operation for a value.`)
        return null
    }
  }

  function compare(e: Expr, row: Row, depth: number) {
    const { op, sides, allow } = comparison(e)!
    const kinds = several(op, sides, 2).map((s) => value(s, row, depth + 1))
    const [a, b] = kinds
    if (!a || !b) return
    const dates =
      kinds.includes("date") && sides.every((s, i) => isDate(s, kinds[i]!))
    if (!dates && a !== b)
      return fail(`"${op}" cannot compare ${KIND[a]} with ${KIND[b]}.`)
    if (a === "list") return fail(`"${op}" cannot compare lists. Use "in".`)
    const ordered = dates || a === "number"
    if (!ordered && op !== "eq" && op !== "ne")
      return fail(`"${op}" only works with numbers and dates.`)
    if (allow === undefined) return
    const parts = isObject(allow) ? Object.entries(allow) : []
    const allowed = dates ? ["abs"] : a === "number" ? ["abs", "pct"] : []
    if (
      !isObject(allow) ||
      parts.some(
        ([k, n]) =>
          !allowed.includes(k) || !(Number.isFinite(n) && (n as number) >= 0)
      )
    )
      fail(
        '"allow" takes "abs" (a number, or days for dates) and "pct" (percent, for numbers only), not below 0.'
      )
  }

  function condition(node: unknown, row: Row, depth: number): void {
    const found = operation(node, depth)
    if (!found) return
    const [op, arg] = found
    const inner = (x: unknown, r = row) => condition(x, r, depth + 1)
    if (comparison(node as Expr)) return compare(node as Expr, row, depth)
    if ("allow" in (node as object))
      fail(`"allow" cannot be used with "${op}".`)
    const known = op as Exclude<ConditionOp, CompareOp>
    switch (known) {
      case "and":
      case "or":
        return several(op, arg).forEach((x) => inner(x))
      case "if":
        return several(op, arg, 2).forEach((x) => inner(x))
      case "not":
        return inner(arg)
      case "in": {
        const [what, options] = several(op, arg, 2)
        if (what === undefined) return
        const kind = value(what, row, depth + 1)
        const listKind = value(options, row, depth + 1)
        if (listKind && listKind !== "list")
          fail('"in" needs a list of texts to look in.')
        if (kind && kind !== "text" && kind !== "date")
          fail('"in" only works with text and dates.')
        return
      }
      case "contains":
        for (const part of several(op, arg, 2)) {
          const kind = value(part, row, depth + 1)
          if (kind && kind !== "text") fail('"contains" only works with text.')
        }
        return
      case "present":
      case "missing": {
        // "no" and "not signed" are values too, so an empty signature box would count as there
        if (ref(arg, row) === "boolean")
          fail(
            `"${op}" cannot be used with a yes/no value. Use "is_true", or "not" around it.`
          )
        return
      }
      case "is_true": {
        const kind = ref(arg, row)
        if (kind && kind !== "boolean") fail('"is_true" needs a yes/no field.')
        return
      }
      case "every":
      case "some": {
        const t = table(op, arg)
        if (t !== null) inner((arg as { check?: unknown }).check, t)
        return
      }
      case "has_match":
        return void match(op, arg, row)
      case "ask":
        return ask(arg)
      default:
        known satisfies never
        fail(`"${op}" is not a known operation for a condition.`)
    }
  }

  const questions = new Map<string, string>()
  const same = (question: string, documents: string[]) =>
    JSON.stringify([question, ...[...new Set(documents)].sort()])
  function ask(arg: unknown) {
    const parsed = z
      .object({
        id: text,
        documents: z.array(z.string()).min(1),
        question: text,
      })
      .safeParse(arg)
    if (!parsed.success)
      return fail('"ask" needs an id, at least one paper and a question.')
    const { id, documents, question } = parsed.data
    for (const d of documents)
      if (!def.documents.some((x) => x.key === d))
        fail(
          `The question "${question}" is about a paper "${d}" that is not listed.`
        )
    // Each id is asked once, so one answer would count for the papers of the other question too
    const key = same(question, documents)
    if (questions.has(id) && questions.get(id) !== key)
      fail(`Two questions have the same id "${id}". Give each its own id.`)
    questions.set(id, key)
  }

  condition(def.formula, null, 0)
  if (!errors.length && !fieldsUsed(def).length && !asksNeeded(def).length)
    fail("The rule does not look at anything on the papers.")
  return [...new Set(errors)]
}

const KIND: Record<Kind, string> = {
  number: "a number",
  date: "a date",
  text: "text",
  boolean: "a yes/no value",
  list: "a list",
}
/** A real date, or one written in the rule as YYYY-MM-DD. */
const isDate = (node: unknown, kind: Kind | null) =>
  kind === "date" ||
  kind === null || // already reported
  (isObject(node) &&
    typeof node.const === "string" &&
    dayNumber(node.const) !== null)
