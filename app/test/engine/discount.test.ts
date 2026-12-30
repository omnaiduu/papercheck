/** A discount is printed "5,000", "-5,000", "(5,000)" or "5,000-". None of them may change the answer, and a bare "sub" may never pass because of the sign. */
import { describe, expect, it, test } from "vitest"
import { explain } from "@shared/explain"
import type { Cell, Expr, Field, ValueExpr, WorkflowDefinition } from "@shared/types"
import { validateDefinition } from "@shared/validate"
import { parseCell, type NumberStyle } from "@shared/values"
import { CHAT } from "../../worker/prompts"
import { c, check, def, missing, table, unreadable, type Papers } from "./helpers"

const money = (name: string, description: string): Field => ({ name, type: "money", description })
const FIELDS: Field[] = [
  money("form.total", "printed total"), money("form.items", "price of the items"),
  money("form.discount", "discount"), money("form.voucher", "voucher"), money("form.old", "balance before"),
  {
    name: "form.lines", type: "table", description: "discount lines", itemColumn: "item",
    columns: [{ name: "item", type: "text", description: "discount name" }, { name: "cut", type: "money", description: "amount taken off" }],
  },
]
const rule = (formula: Expr): WorkflowDefinition => def(formula, { fields: FIELDS })
const printed = (source: string, style?: NumberStyle): Cell => parseCell("money", "found", source, style)
const amounts = (cells: Record<string, string | number | Cell>, rest: Papers = {}): Papers => ({
  ...rest,
  cells: Object.fromEntries(Object.entries(cells).map(([k, v]) => [`form.${k}`, typeof v === "object" ? v : printed(String(v))])),
})
const run = (formula: Expr, p: Papers) => check(rule(formula), p)
const verdict = (formula: Expr, p: Papers) => run(formula, p).verdict

const f = (name: string): ValueExpr => ({ field: `form.${name}` })
const off = (v: ValueExpr): ValueExpr => ({ taken_off: v })
const less = (cut: ValueExpr): ValueExpr => ({ sub: [f("items"), cut] })
const atMost = (value: ValueExpr): Expr => ({ le: [f("total"), value] })
const rows = (...cuts: (string | Cell)[]) => ({
  tables: { "form.lines": table(cuts.map((v, i) => ({ item: `D${i}`, cut: typeof v === "string" ? printed(v) : v }))) },
})
const allCuts: ValueExpr = { sum: { table: "form.lines", col: "cut" } }

const WAYS = ["5,000", "-5,000", "(5,000)", "5,000-"]

describe("taken off", () => {
  test.each(WAYS)("%s gives the same answers", (way) => {
    const right = atMost(less(off(f("discount"))))
    expect(verdict(right, amounts({ items: "58,000", discount: way, total: "53,000" }))).toBe("pass")
    // Adding the discount would let 60,000 pass where 53,000 is right
    expect(verdict(right, amounts({ items: "58,000", discount: way, total: "60,000" }))).toBe("problem")
  })
  test("zero", () => {
    expect(verdict(atMost(less(off(f("discount")))), amounts({ items: "58,000", discount: "-0", total: "58,000" }))).toBe("pass")
  })
  test.each<[string, Cell]>([
    ["unreadable", unreadable], ["missing", missing], ["unclear", printed("5 lakh")],
  ])("a discount that is %s is not sure", (_name, cell) => {
    expect(verdict(atMost(less(off(f("discount")))), amounts({ items: "58,000", discount: cell, total: "1" }))).toBe("not_sure")
  })
  test("two discounts, each taken off by itself, may be printed differently", () => {
    const both = atMost({ sub: [less(off(f("discount"))), off(f("voucher"))] })
    expect(verdict(both, amounts({ items: "58,000", discount: "-5,000", voucher: "3,000", total: "50,000" }))).toBe("pass")
    expect(verdict(both, amounts({ items: "58,000", discount: "-5,000", voucher: "3,000", total: "50,001" }))).toBe("problem")
  })
  test("rows with the same sign are added up, over pages too", () => {
    const right = atMost(less(off(allCuts)))
    for (const cuts of [["-5,000", "(1,000)"], ["5,000", "1,000"], ["5,000-", "-1,000"], ["-5,000", "-1,000", "0"]]) {
      expect(verdict(right, amounts({ items: "58,000", total: "52,000" }, rows(...cuts))), String(cuts)).toBe("pass")
      expect(verdict(right, amounts({ items: "58,000", total: "53,000" }, rows(...cuts))), String(cuts)).toBe("problem")
    }
  })
  test("rows with mixed signs are not sure", () => {
    const got = run(atMost(less(off(allCuts))), amounts({ items: "58,000", total: "1" }, rows("-5,000", "1,000")))
    expect(got.verdict).toBe("not_sure")
    expect(got.reason).toMatch(/minus sign/)
  })
  test("a row outside the where does not count, also not for its sign", () => {
    const only: ValueExpr = { sum: { table: "form.lines", col: "cut", where: { ne: [{ col: "item" }, c("D1")] } } }
    expect(verdict(atMost(less(off(only))), amounts({ items: "58,000", total: "53,000" }, rows("-5,000", "1,000")))).toBe("pass")
  })
  test.each<[string, ValueExpr]>([
    ["mul", { mul: [c(2), off(f("discount"))] }],
    ["min", { min: [off(f("discount")), c(10_000)] }],
    ["max", { max: [off(f("discount")), c(0)] }],
  ])("inside %s the sign still does not matter", (_name, v) => {
    const answers = WAYS.map((way) => verdict({ eq: [f("total"), v] }, amounts({ discount: way, total: "10,000" })))
    expect(new Set(answers).size).toBe(1)
    expect(answers[0]).toBe(_name === "mul" ? "pass" : "problem")
  })
  test("with an allowed difference", () => {
    const near: Expr = { eq: [f("total"), less(off(f("discount")))], allow: { abs: 1 } }
    expect(verdict(near, amounts({ items: "58,000", discount: "-5,000", total: "53,001" }))).toBe("pass")
    expect(verdict(near, amounts({ items: "58,000", discount: "-5,000", total: "53,002" }))).toBe("problem")
  })
  it("takes one amount from the papers, nothing worked out", () => {
    const ok = (v: unknown) => validateDefinition(rule(atMost(less(v as ValueExpr)))).ok
    expect([off(f("discount")), off(allCuts)].map(ok)).toEqual([true, true])
    expect([off(c(5)), off({ sub: [f("discount"), c(1)] }), off({ min: [f("discount"), c(1)] }), { taken_off: [f("discount")] }].map(ok))
      .toEqual([false, false, false, false])
  })
  it("is said in words that differ from the bare amount", () => {
    const words = (v: ValueExpr) => explain(rule(atMost(v)))[0]!
    expect(words(less(off(f("discount"))))).toMatch(/minus \(discount without its sign\)/)
  })
})

describe("a bare sub of a discount printed with a minus", () => {
  test.each(["-5,000", "(5,000)", "5,000-"])("%s is never sure", (way) => {
    for (const total of ["1", "53,000", "60,000", "99,000"]) {
      const got = run(atMost(less(f("discount"))), amounts({ items: "58,000", discount: way, total }))
      expect(got.verdict, total).toBe("not_sure")
    }
    expect(run(atMost(less(f("discount"))), amounts({ items: "58,000", discount: way, total: "1" })).reason).toMatch(/minus/)
  })
  test("also the sum of a column, and a sum inside it", () => {
    for (const cut of [allCuts, { add: [allCuts, c(0)] }, { mul: [allCuts, c(1)] }] as ValueExpr[])
      expect(verdict(atMost(less(cut)), amounts({ items: "58,000", total: "60,000" }, rows("-5,000")))).toBe("not_sure")
    // Even when the rows add up to more than zero
    expect(verdict(atMost(less(allCuts)), amounts({ items: "58,000", total: "1" }, rows("-1,000", "5,000")))).toBe("not_sure")
  })
  test("without a minus it works as before", () => {
    expect(verdict(atMost(less(f("discount"))), amounts({ items: "58,000", discount: "5,000", total: "53,000" }))).toBe("pass")
  })
  test("the price of this: an honest negative balance cannot be subtracted either", () => {
    const change: Expr = { eq: [f("total"), { sub: [f("items"), f("old")] }] }
    expect(verdict(change, amounts({ items: "100", old: "-50", total: "150" }))).toBe("not_sure")
  })
  test("comparing and adding a negative amount is as before", () => {
    expect(verdict({ lt: [f("old"), c(0)] }, amounts({ old: "-50" }))).toBe("pass")
    expect(verdict({ eq: [f("total"), { add: [f("items"), f("discount")] }] }, amounts({ items: "58,000", discount: "-5,000", total: "53,000" }))).toBe("pass")
  })
})

describe("a minus behind the amount", () => {
  it("is read as a minus", () => {
    expect(printed("5,000-").value).toBe(-5000)
    expect(printed("$ 1.250,50-", "comma").value).toBe(-1250.5)
  })
  // These may well mean a plain price, or the start of something that was cut off
  test.each(["500-", "5,000 -", "5,000.-", "5,000,-", "5,000–", "Rs. 5,000-", "₹5,000-", "CHF 5,000-", "-5,000-"])("%s stays unclear", (source) => {
    expect(printed(source)).toMatchObject({ status: "ambiguous" })
  })
  it("is only for money", () => {
    expect(parseCell("number", "found", "5,000-")).toMatchObject({ status: "ambiguous" })
  })
  // "70,000-" may be a price written carelessly. A limit must not pass because it was read as minus 70,000
  it("never decides a rule by itself", () => {
    for (const formula of [atMost(c(55_000)), { ge: [f("total"), c(0)] }, { eq: [f("total"), { add: [f("items"), c(0)] }] }] as Expr[])
      expect(verdict(formula, amounts({ items: "1", total: "70,000-" }))).toBe("not_sure")
    const where: ValueExpr = { sum: { table: "form.lines", col: "cut", where: { lt: [{ col: "cut" }, c(0)] } } }
    expect(verdict({ eq: [off(where), c(0)] }, amounts({}, rows("5,000-")))).toBe("not_sure")
  })
})

describe("a discount or tax that is only on some papers", () => {
  const there = { present: { field: "form.discount" } } as Expr
  const gone = { missing: { field: "form.discount" } } as Expr
  const whenPrinted: Expr = {
    and: [
      { if: [there, { eq: [f("total"), less(off(f("discount")))] }] },
      { if: [gone, { eq: [f("total"), f("items")] }] },
    ],
  }
  test.each<[string, string | Cell, string, string]>([
    ["printed and taken off", "-5,000", "53,000", "pass"],
    ["printed and not taken off", "-5,000", "58,000", "problem"],
    ["not printed", missing, "58,000", "pass"],
    ["not printed, wrong total", missing, "53,000", "problem"],
    ["unreadable, total as without it", unreadable, "58,000", "not_sure"],
    ["unreadable, total as with it", unreadable, "53,000", "not_sure"],
  ])("%s", (_name, discount, total, want) => {
    expect(verdict(whenPrinted, amounts({ items: "58,000", discount, total }))).toBe(want)
  })
})

describe("the rule-writing prompt", () => {
  const drafts = CHAT.split("\n").filter((l) => l.startsWith('{"kind":"draft"')).map((l) => JSON.parse(l).draft as WorkflowDefinition)
  it("has only examples that are valid", () => {
    expect(drafts.length).toBeGreaterThan(3)
    for (const draft of drafts) expect(validateDefinition(draft).ok, draft.name).toBe(true)
  })
  it("shows how to take off a discount that is only sometimes printed", () => {
    const example = drafts.find((d) => JSON.stringify(d).includes("taken_off"))!
    const paper = (discount: string | Cell, total: string) => check(example, {
      cells: {
        "receipt.subtotal": printed("58,000"), "receipt.total": printed(total),
        "receipt.discount": typeof discount === "string" ? printed(discount) : discount, "receipt.tax": missing,
      },
    }).verdict
    expect(paper("-5,000", "53,000")).toBe("pass")
    expect(paper("5,000", "53,000")).toBe("pass")
    expect(paper(missing, "58,000")).toBe("pass")
    expect(paper("-5,000", "60,000")).toBe("problem")
  })
})
