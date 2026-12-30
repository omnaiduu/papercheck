/**
 * How the model changes a rule: it writes one small check, and code joins it to the rule. A rule is a list of checks
 * that must all hold, so a check that is added can only make it stricter. And how what it wrote is read.
 */
import type { Refused } from "../shared/chat-types"
import { describeCondition, sentence } from "../shared/derive"
import type { Expr, Field, WorkflowDefinition } from "../shared/types"
import { mended } from "./model"

type Obj = Record<string, unknown>
const isObj = (x: unknown): x is Obj =>
  typeof x === "object" && x !== null && !Array.isArray(x)

/** The parts that must all hold. */
function checksOf(formula: unknown): unknown[] {
  return isObj(formula) && Array.isArray(formula.and)
    ? formula.and.flatMap(checksOf)
    : [formula]
}
export const inWords = (def: WorkflowDefinition) =>
  (checksOf(def.formula) as Expr[]).map(
    (c, i) => `${i + 1}. ${sentence(describeCondition(def, c, null))}`
  )
const joined = (checks: unknown[]) =>
  checks.length === 1 ? checks[0] : { and: checks }

const NO_CHECK = (n: unknown, all: number) => ({
  errors: [`There is no check ${String(n)}. The rule has ${all}.`],
})

/** A whole new rule. */
export function asRule(parts: Obj): { written: unknown } | Refused {
  const missing = ["documents", "fields", "formula", "actions"].filter(
    (name) => parts[name] === undefined
  )
  return missing.length
    ? {
        errors: [
          `The rule has no ${missing.join(", no ")}. Give every part, and [] for actions when there are none.`,
        ],
      }
    : { written: parts }
}

/** The rule with one more check, or with another in place of check `instead_of`. Not validated yet. */
export function withCheck(
  def: WorkflowDefinition,
  { check, fields, sentence: words, instead_of: old }: Obj
): { written: unknown } | Refused {
  const checks = checksOf(def.formula)
  const kept = checks.filter((_, i) => i + 1 !== old)
  if (typeof old === "number" && kept.length === checks.length)
    return NO_CHECK(old, checks.length)
  const there = new Set(kept.map((c) => JSON.stringify(c)))
  const added = checksOf(check).filter((c) => !there.has(JSON.stringify(c)))
  if (!added.length)
    return {
      errors: ["The rule has this check already. Tell the person so."],
    }
  const all = withFields(def.fields, Array.isArray(fields) ? fields : [])
  if ("errors" in all) return all
  return {
    written: {
      ...def,
      sentence: words ?? def.sentence,
      fields: all.fields,
      formula: joined([...kept, ...added]),
    },
  }
}

export function withoutCheck(
  def: WorkflowDefinition,
  { number, sentence: words }: Obj
): { written: unknown } | Refused {
  const checks = checksOf(def.formula)
  const kept = checks.filter((_, i) => i + 1 !== number)
  if (kept.length === checks.length) return NO_CHECK(number, checks.length)
  if (!kept.length)
    return {
      errors: [
        "This is the only check of the rule. Make another rule with propose_rule, or ask what should be checked.",
      ],
    }
  return {
    written: {
      ...def,
      sentence: words ?? def.sentence,
      formula: joined(kept),
    },
  }
}

/** A field that is there stays as it is: other checks read it. A table gets the columns that are new. */
function withFields(
  before: Field[],
  added: unknown[]
): { fields: unknown[] } | Refused {
  const fields: unknown[] = [...before]
  for (const field of added) {
    const i = fields.findIndex(
      (f) => isObj(f) && isObj(field) && f.name === field.name
    )
    if (i < 0) {
      fields.push(field)
      continue
    }
    const [old, more] = [fields[i] as Obj, field as Obj]
    const clash = (name: unknown, was: unknown) => ({
      errors: [
        `"${String(name)}" is in the rule already, with the type ${String(was)}. Use it as it is, or give the new value another name.`,
      ],
    })
    if (old.type !== more.type) return clash(old.name, old.type)
    if (!Array.isArray(old.columns) || !Array.isArray(more.columns)) continue
    const columns = [...(old.columns as Obj[])]
    for (const column of more.columns as Obj[]) {
      const same = columns.find((c) => c.name === column.name)
      if (!same) columns.push(column)
      else if (same.type !== column.type) return clash(same.name, same.type)
    }
    fields[i] = { ...old, columns }
  }
  return { fields }
}

// ---------------------------------------------------------------- reading what the model wrote
const PARTS = ["documents", "fields", "formula", "actions", "check"]

/** The parts of a rule or of a check. A part can come as text, with a bracket too few or too many. */
export function asWritten(input: unknown): { written: Obj } | Refused {
  const whole = (input as { definition?: unknown } | null)?.definition ?? input
  const errors: string[] = []
  const read = (name: string, value: unknown) => {
    if (typeof value !== "string") return value
    const ways = [mended(value), mended(value, true)].filter(
      (w) => w !== undefined
    )
    const good = ways.filter(
      (w) =>
        isJson(value) || certain(isObj(w) && "formula" in w ? w.formula : w)
    )
    if (new Set(good.map((g) => JSON.stringify(g))).size !== 1)
      errors.push(faultOf(name, value))
    return good[0]
  }
  const written = read("definition", whole)
  if (errors.length) return { errors }
  if (!isObj(written)) return { errors: ["Give the parts of the rule."] }
  const parts = Object.entries(written).map(([name, value]) => [
    name,
    PARTS.includes(name) ? read(name, value) : value,
  ])
  return errors.length
    ? { errors }
    : { written: Object.fromEntries(parts) as Obj }
}

const isJson = (text: string) => {
  try {
    JSON.parse(text)
    return true
  } catch {
    return false
  }
}

/** Where the text stops being JSON, in its own words. */
function faultOf(name: string, text: string) {
  let at = text.length
  try {
    JSON.parse(text)
  } catch (error) {
    at = Number(/position (\d+)/.exec(String(error))?.[1] ?? at)
  }
  return `The ${name} is not JSON: a bracket is missing or too many just before or at the end of ${JSON.stringify(text.slice(Math.max(0, at - 80), at + 1))}. Close every { and [ where its own part ends, and write it again.`
}

/** Operations with exactly two inside. A lost bracket mostly shows here. */
const PAIRS = /^(if|eq|ne|lt|le|gt|ge|in|contains|sub|div|days)$/

/**
 * Whether brackets that were put back leave one meaning. In a list that needs only one of its conditions, or that
 * counts only sometimes, a condition could have slipped in that stood beside it, and the rule would be looser than
 * what was written. So lists of conditions may only stand at the top or as the first part of an "if".
 */
function certain(node: unknown, top = true): boolean {
  if (Array.isArray(node)) return node.every((n) => certain(n, false))
  if (!isObj(node)) return true
  return Object.entries(node).every(([op, arg]) => {
    if (op === "or" || op === "not") return false
    if (op === "and")
      return top && Array.isArray(arg) && arg.every((n) => certain(n))
    if (!PAIRS.test(op)) return certain(arg, false)
    if (!Array.isArray(arg) || arg.length !== 2) return false
    return certain(arg[0], op === "if") && certain(arg[1], false)
  })
}
