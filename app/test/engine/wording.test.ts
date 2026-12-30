/** A sentence about the rule must say what the engine checks. Here the sentences are read back and compared with it. */
import { describe, expect, it, test } from "vitest"
import { explain } from "@shared/explain"
import type { CompareOp, Expr, Field, Tolerance, ValueExpr } from "@shared/types"
import { c, def, f, verdict } from "./helpers"

const L = "form.lines", S = "slip.lines"
/** The one condition of a rule, without the introduction and the full stop. */
const say = (formula: Expr, fields?: Field[]) =>
  explain(def(formula, fields && { fields }))[0]!.replace(/^The papers pass when this is true: /, "").replace(/\.$/, "")

const OPS: CompareOp[] = ["eq", "ne", "lt", "le", "gt", "ge"]
const TOLERANCES: (Tolerance | undefined)[] = [undefined, { abs: 3 }, { pct: 10 }, { abs: 1, pct: 5 }]
const LEFT = lowerFirst(def({ and: [] }).fields.find((x) => x.name === "form.asked")!.description)
function lowerFirst(text: string) {
  return text[0]!.toLowerCase() + text.slice(1)
}

/** What a person would understand, written without looking at the engine. */
function understood(sentence: string, a: number, b: number): boolean {
  const size = (text: string) =>
    text.split(" plus ").reduce((n, t) => n + (t.endsWith("%") ? (Math.abs(b) * parseFloat(t)) / 100 : parseFloat(t)), 0)
  const [, words, rest = ""] = new RegExp(`^${LEFT} (is .*?) ${b}((?:,| \\().*)?$`).exec(sentence) ?? []
  const by = /^, by (more than|at least) (.+)$/.exec(rest)
  const allowed = /^ \(a difference of (up to|less than) (.+) is allowed\)$/.exec(rest)
  expect(rest === "" || by || allowed, sentence).toBeTruthy()
  const gap = Math.abs(a - b)
  const plain: Record<string, boolean> = {
    "is equal to": a === b, "is different from": a !== b, "is less than": a < b,
    "is not more than": !(a > b), "is more than": a > b, "is not less than": !(a < b),
  }
  expect(Object.keys(plain), sentence).toContain(words)
  if (by) return plain[words!]! && (by[1] === "more than" ? gap > size(by[2]!) : gap >= size(by[2]!))
  if (allowed) return plain[words!]! || (allowed[1] === "up to" ? gap <= size(allowed[2]!) : gap < size(allowed[2]!))
  return plain[words!]!
}

describe("comparisons", () => {
  const cases = OPS.flatMap((op) => TOLERANCES.flatMap((allow) => [0, 1, 2].map((nots) => [op, allow, nots] as const)))
  test.each(cases)("%s, allowing %o, inside %i nots", (op, allow, nots) => {
    let rule = { [op]: [f("asked"), c(20)], ...(allow && { allow }) } as Expr
    for (let i = 0; i < nots; i++) rule = { not: rule }
    const sentence = say(rule)
    for (const a of [-20, 0, 16, 17, 18, 19, 19.5, 20, 20.5, 21, 22, 23, 24, 40])
      expect(verdict(rule, { cells: { "form.asked": a } }), `${a}: ${sentence}`).toBe(understood(sentence, a, 20) ? "pass" : "problem")
  })
  test.each<[CompareOp, string, string]>([
    ["eq", "is the same day as", "is a different day than"],
    ["lt", "is before", "is on or after"],
    ["le", "is on or before", "is after"],
  ])("dates keep their own words: %s", (op, words, opposite) => {
    const rule = { [op]: [f("from"), c("2026-03-05")] } as Expr
    expect(say(rule)).toContain(` ${words} 5 Mar 2026`)
    expect(say({ not: rule })).toContain(` ${opposite} 5 Mar 2026`)
  })
})

describe("calculations", () => {
  const value = (v: ValueExpr) => / is equal to (.*)$/.exec(say({ eq: [f("asked"), v] }))![1]
  const [asked, allowed] = [LEFT, lowerFirst(def({ and: [] }).fields.find((x) => x.name === "form.allowed")!.description)]
  test.each<[string, ValueExpr, string]>([
    ["the number of the rule comes first", { mul: [f("allowed"), c(2)] }, `2 × ${allowed}`],
    ["also when it was first", { mul: [c(2), f("allowed")] }, `2 × ${allowed}`],
    ["two values keep their order", { mul: [f("asked"), f("allowed")] }, `${asked} × ${allowed}`],
    ["a sum in a product has brackets", { mul: [{ add: [f("asked"), c(1)] }, c(2)] }, `2 × (${asked} plus 1)`],
    ["a product in a sum", { add: [{ mul: [f("asked"), c(2)] }, c(1)] }, `2 × ${asked}, plus 1`],
    ["a product taken away", { sub: [c(9), { mul: [f("asked"), c(2)] }] }, `9 minus (2 × ${asked})`],
    ["a discount taken off", { sub: [c(9), { taken_off: f("asked") }] }, `9 minus (${asked} without its sign)`],
    ["the size of a smallest", { min: [{ taken_off: f("asked") }, c(1)] }, `the smallest of (${asked} without its sign) and 1`],
    ["a division keeps its order", { div: [c(9), f("asked")] }, `9 divided by ${asked}`],
  ])("%s", (_name, v, want) => expect(value(v)).toBe(want))
})

describe("tables", () => {
  const items: Field[] = def({ and: [] }).fields.map((x) =>
    x.name === L ? { ...x, description: "Items billed" } : x.name === S ? { ...x, description: "Items delivered, one per row" } : x
  )
  const qty: Expr = { le: [{ col: "qty" }, { matched: { table: S, col: "qty" } }] }
  const every = (check: Expr): Expr => ({ every: { table: L, check } })
  const some = (check: Expr): Expr => ({ some: { table: L, check } })
  const there: Expr = { has_match: { table: S } }
  test.each<[string, Expr, string]>([
    ["a match", every(there), "every billed item is also on the weighing slip"],
    ["no match", every({ not: there }), "for every billed item, the item is not on the weighing slip"],
    ["a comparison", every(qty), "for every billed item, quantity asked is not more than quantity received on the weighing slip"],
    ["not every", { not: every(qty) }, "there is a row in items billed where quantity asked is more than quantity received on the weighing slip"],
    ["not every match", { not: every(there) }, "there is a row in items billed where the item is not on the weighing slip"],
    ["some", some(there), "there is at least one row in items billed where the item is also on the weighing slip"],
    ["none", { not: some(there) }, "there is no row in items billed where the item is also on the weighing slip"],
    ["two parts inside an or", { or: [every({ or: [there, qty] }), some(there)] },
      "(for every billed item, the item is also on the weighing slip or quantity asked is not more than quantity received on the weighing slip) or (there is at least one row in items billed where the item is also on the weighing slip)"],
  ])("%s", (_name, rule, want) => expect(say(rule, items)).toBe(want))
  test.each(["Things we needed", "Items", "Items needed and billed", "Money spent, one row per voucher", "Items red", "Items billed twice"])(
    "the description %o stays as it is", (description) => {
      const fields = items.map((x) => (x.name === L ? { ...x, description } : x))
      const name = lowerFirst(description.split(",")[0]!)
      expect(say(every(there), fields)).toBe(`for every row in ${name}, the item is also on the weighing slip`)
    })
})

describe("the rest", () => {
  const question = "Is it dated?"
  test.each<[string, Expr, string, string]>([
    ["there", { present: { field: "form.city" } }, " is there", " is missing"],
    ["yes", { is_true: { field: "form.signed" } }, " is “yes”", " is “no”"],
    ["one of a list", { in: [f("city"), c(["Pune", "Goa"])] }, " is Pune or Goa", " is not Pune or Goa"],
    ["a part of a text", { contains: [f("city"), c("Pu")] }, " contains “Pu”", " does not contain “Pu”"],
    ["a question", { ask: { id: "a", documents: ["form"], question } }, `AI answers yes to “${question}”`, `AI answers no to “${question}”`],
  ])("%s, and its opposite", (_name, rule, words, opposite) => {
    expect(say(rule)).toContain(words)
    expect(say({ not: rule })).toContain(opposite)
    expect(say({ not: { not: rule } })).toBe(say(rule))
  })
  it("missing is the opposite of there", () => {
    expect(say({ missing: { field: "form.city" } })).toBe(say({ not: { present: { field: "form.city" } } }))
  })
})
