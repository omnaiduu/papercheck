/**
 * For a rule that is being written: a discount may be printed "5,000" or "-5,000", so it is money and is used only
 * inside "taken_off". The engine does not ask this of rules that exist. Which field is a discount is told by its
 * words: a short list, whole words.
 */
import { documentOf } from "./derive"
import type { FieldType, WorkflowDefinition } from "./types"

const WORD =
  "(?:discounts?|rebates?|vouchers?|coupons?|markdowns?|savings|cash ?back|money back|(?:amount |taken )off|diskon|potongan|descuentos?|descontos?|remises?|rabatt|sconto|korting)"
const DISCOUNT = new RegExp(
  `(?<!\\p{L})${WORD}(?!\\p{L})|割引|値引|折扣|скидка`,
  "u"
)
/** "Total after discount" and "discount price" are amounts that are paid, not amounts taken off. */
const NOT_ONE = new RegExp(
  `(?<!\\p{L})(?:(?:after|before|with|without|including|excluding|incl|excl|inclusive of|exclusive of|net of|no|setelah|sebelum)\\.? (?:(?:the|a|any|all|its|their|this|that) )?${WORD}|(?:minus|less) (?:the|a|any|all|its|this|that) ${WORD}|${WORD} (?:price|included|excluded))(?!\\p{L})`,
  "gu"
)
/** A number that says how much in another way: "discount percentage", "number of vouchers". */
const NOT_MONEY =
  /%|percent|persen|\b(?:rate|number|count|how many|quantity|points|code)\b/

interface Named {
  name: string
  type: FieldType
  description: string
}
function isDiscount({ name, type, description }: Named) {
  if (type !== "money" && type !== "number") return false
  const words = `${name.slice(name.indexOf(".") + 1)} . ${description}`
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[_\s-]+/g, " ")
  if (type === "number" && NOT_MONEY.test(words)) return false
  return DISCOUNT.test(words.replace(NOT_ONE, " "))
}

/** The discounts of a rule that are not money, or stand outside "taken_off". `known` are fields that are one anyway. */
export function bareDiscounts(
  def: WorkflowDefinition,
  known: string[] = []
): string[] {
  // A scalar is "form.field", a column "form.table column"
  const discounts = new Map<string, string>()
  const wrong = new Set<string>()
  const see = (key: string, field: Named) => {
    if (!known.includes(field.name) && !isDiscount(field)) return
    discounts.set(key, field.name)
    if (field.type !== "money") wrong.add(field.name)
  }
  for (const f of def.fields)
    if (f.type !== "table") see(f.name, f)
    else
      for (const c of f.columns)
        see(`${f.name} ${c.name}`, {
          ...c,
          name: `${documentOf(f.name)}.${c.name}`,
        })

  const used = (key: string) => {
    const name = discounts.get(key)
    if (name) wrong.add(name)
  }
  type At = { table: string; col: string; where?: unknown }
  /** The operations that name a place or a row. Any other is only walked through. */
  type Node = {
    present?: unknown
    missing?: unknown
    taken_off?: { sum?: At }
    every?: { table: string; check: unknown }
    some?: { table: string; check: unknown }
    count?: { table: string; where?: unknown }
    sum?: At
    matched?: At
    field?: unknown
    col?: unknown
  }
  const walk = (node: unknown, row: string): void => {
    if (typeof node !== "object" || node === null) return
    // Before anything else: an array has "every" and "some" of its own
    if (Array.isArray(node)) return node.forEach((inner) => walk(inner, row))
    const n = node as Node
    if (n.present || n.missing) return
    if (n.taken_off)
      return walk(n.taken_off.sum?.where, n.taken_off.sum?.table ?? row)
    const rows = n.every ?? n.some
    if (rows) return walk(rows.check, rows.table)
    if (n.count) return walk(n.count.where, n.count.table)
    if (n.sum) {
      used(`${n.sum.table} ${n.sum.col}`)
      return walk(n.sum.where, n.sum.table)
    }
    if (n.matched) return used(`${n.matched.table} ${n.matched.col}`)
    if (typeof n.field === "string") return used(n.field)
    if (typeof n.col === "string") return used(`${row} ${n.col}`)
    Object.values(node).forEach((inner) => walk(inner, row))
  }
  walk(def.formula, "")
  return [...wrong]
}
