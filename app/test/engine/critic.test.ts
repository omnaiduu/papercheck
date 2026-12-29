/** Bugs found by comparing the engine with a second one and with thousands of made-up rules, and the cases next to them. */
import { describe, expect, it, test } from "vitest"
import { explain, examples } from "@shared/explain"
import { parseCell } from "@shared/values"
import type { Expr, ValueExpr } from "@shared/types"
import { validateDefinition } from "@shared/validate"
import { answer, c, check, def, f, match, table, unreadable, verdict } from "./helpers"

const L = "form.lines"

describe("a wrong pass", () => {
  test.each<[string, Expr]>([
    ["count", { ge: [{ count: { table: L } }, c(2)] }],
    ["every", { every: { table: L, check: { is_true: { col: "checked" } } } }],
    ["sum", { ge: [{ sum: { table: L, col: "cost" } }, c(100)] }],
  ])("a row that may have been read twice stays a doubt when one of its values is hidden: %s", (_name, rule) => {
    const pen = { item: "Pen", qty: 5, cost: 50, checked: true }
    expect(verdict(rule, { tables: { [L]: table([pen, pen]) } })).toBe("not_sure")
    expect(verdict(rule, { tables: { [L]: table([pen, { ...pen, qty: unreadable }]) } })).toBe("not_sure")
    expect(verdict(rule, { tables: { [L]: table([pen, { ...pen, item: "Ink", qty: unreadable }]) } })).toBe("pass")
  })
  it("an AI answer about a paper that was not sent does not count", () => {
    const rule: Expr = { ask: { id: "same", documents: ["form", "slip"], question: "Is it the same person?" } }
    expect(verdict(rule, { notSent: ["slip"], answers: [answer("same", "yes")] })).toBe("not_sure")
  })
  test.each(["$2M", "$1.5 M", "₹2L", "2 millions", "5 Mio", "5 Mrd", "Rs. in lakhs 5", "minus 50", "Total - 500", "No.-17", "5O", "l00"])(
    "%j is not a plain amount", (source) => expect(parseCell("money", "found", source)).toMatchObject({ status: "ambiguous", value: null }),
  )
  test.each<[string, number]>([["USD -50", -50], ["-$50", -50], ["$-50", -50], ["K 500", 500], ["500 only", 500], ["Total 500", 500], ["5 litres", 5]])(
    "%j is still %d", (source, value) => expect(parseCell("money", "found", source).value).toBe(value),
  )
  it("a size in metres or litres is still a number", () => {
    expect(parseCell("number", "found", "5 m").value).toBe(5)
    expect(parseCell("number", "found", "2 L").value).toBe(2)
  })
  test.each(["-", "—", "______", "....."])("%j on an empty line is not proof of a signature", (source) => {
    const cell = parseCell("text", "found", source)
    expect(verdict({ present: { field: "form.city" } }, { cells: { "form.city": cell } })).toBe("not_sure")
  })
})

describe("a wrong problem", () => {
  it("the same name with an accent typed in another way", () => {
    expect(verdict({ eq: [f("city"), f("office")] }, { cells: { "form.city": "Orle\u0301ans", "form.office": "Orl\u00e9ans" } })).toBe("pass")
  })
})

describe("findings", () => {
  it("a problem that only counts because of an AI answer is an opinion", () => {
    const rule: Expr = { if: [{ ask: { id: "a", documents: ["form"], question: "Is it urgent?" } }, { le: [f("asked"), c(3)] }] }
    const got = check(def(rule), { cells: { "form.asked": 5 }, answers: [answer("a", "yes")] })
    expect(got.findings[0]).toMatchObject({ verdict: "problem", opinion: true })
  })
  it("says what is wrong when every row fits but one should not", () => {
    const rule: Expr = { not: { every: { table: L, check: { ge: [{ col: "qty" }, c(1)] } } } }
    const got = check(def(rule), { tables: { [L]: table([{ item: "Pen", qty: 1 }, { item: "Ink", qty: 2 }]) } })
    expect(got.reason).toBe("Checked all 2 rows in list of things and every one fits.")
  })
  it("does not say that a row fails when the papers pass", () => {
    const rule: Expr = { not: { some: { table: L, check: { eq: [{ col: "item" }, c("Knife")] } } } }
    const got = check(def(rule), { tables: { [L]: table([{ item: "Pen", qty: 1 }]) } })
    expect(got.findings).toMatchObject([{ verdict: "pass", text: "Checked the only row in list of things and it does not match what was looked for." }])
  })
  it("names the unit of a difference in days", () => {
    const rule: Expr = { le: [f("from"), f("until")], allow: { abs: 2 } }
    expect(check(def(rule), { cells: { "form.from": "2026-03-05", "form.until": "2026-03-01" } }).reason).toContain("2 days")
  })
})

describe("explain gives different rules different words", () => {
  const a: Expr = { ge: [f("asked"), c(1)] }
  const inRow = (check: Expr): Expr => ({ every: { table: L, check } })
  const x: Expr = { ge: [{ col: "qty" }, c(1)] }
  test.each<[string, Expr, Expr]>([
    ["every row A, or B", { or: [inRow(x), a] }, inRow({ or: [x, a] })],
    ["not at most, with a tolerance", { not: { le: [f("asked"), c(5)], allow: { abs: 2 } } }, { gt: [f("asked"), c(5)], allow: { abs: 2 } }],
    ["smallest of a sum", { ge: [{ min: [f("asked"), { sub: [f("allowed"), c(1)] }] }, c(1)] }, { ge: [{ sub: [{ min: [f("asked"), f("allowed")] }, c(1)] }, c(1)] }],
  ])("%s", (_name, one, other) => expect(explain(def(one))).not.toEqual(explain(def(other))))

  it("does not say that a difference is allowed where it is required", () => {
    expect(explain(def({ ne: [f("asked"), c(5)], allow: { abs: 2 } }))[0]).toMatch(/different from 5, by more than 2\.$/)
    expect(explain(def({ not: { le: [f("asked"), c(5)], allow: { abs: 2 } } }))[0]).toMatch(/more than 5, by more than 2\.$/)
  })
})

describe("examples look like real papers", () => {
  const notice = (days: number): Expr => ({ ge: [{ days: [{ today: true }, f("from")] }, c(days)] })
  const period: ValueExpr = { days: [f("from"), f("until")] }
  const day = (text: string, name: string) => {
    const said = new RegExp(`${name} is (\\d+ \\w+ \\d+)`, "i").exec(text)?.[1]
    return said ? Date.parse(`${said} UTC`) : null
  }
  test.each<[string, Expr]>([
    ["notice and the right number of days", { and: [notice(20), { eq: [f("asked"), { add: [period, c(1)] }] }] }],
    ["the same with a balance", { and: [notice(20), { eq: [f("asked"), { add: [period, c(1)] }] }, { le: [f("asked"), f("allowed")] }] }],
    ["notice and a longest period", { and: [notice(30), { le: [period, c(5)] }] }],
    ["days left after a reserve", { le: [f("asked"), { sub: [f("allowed"), c(10)] }] }],
    ["two amounts under a small limit", { le: [{ add: [f("price"), f("asked")] }, c(4)] }],
    ["a limit with a half", { le: [f("asked"), c(2.5)] }],
  ])("%s: no negative numbers, whole counts, first day before last day", (_name, rule) => {
    const got = examples(def(rule))
    expect(got.map((x) => x.verdict)).toEqual(expect.arrayContaining(["pass", "problem"]))
    let first: number | null = null, last: number | null = null
    for (const { description } of got) {
      expect(description).not.toMatch(/ -\d/)
      expect(description).not.toMatch(/days (asked for|still available) is \d+\.\d/)
      const from: number | null = day(description, "first day away") ?? first
      const until: number | null = day(description, "last day away") ?? last
      // Later examples only say what changed from the first one
      first ??= from
      last ??= until
      if (from !== null && until !== null) expect(until, description).toBeGreaterThanOrEqual(from)
    }
  })
  it("still shows a negative number when the rule needs one", () => {
    expect(examples(def({ lt: [f("asked"), c(0)] }))[0]).toMatchObject({ verdict: "pass", description: expect.stringContaining("-1") })
  })
  it("shows an amount or a date where one is there, not a word", () => {
    for (const field of ["form.price", "form.from"])
      expect(examples(def({ missing: { field } })).map((x) => x.description).join(" ")).not.toContain("Example")
  })
  it("does not break on limits no paper can reach", () => {
    expect(examples(def({ ge: [period, c(1e12)] })).length).toBeGreaterThan(0)
    expect(examples(def({ eq: [{ count: { table: L } }, c(2.5)] })).length).toBeGreaterThan(0)
  })
})

/** These parts could be taken out of the code and every older test still passed. */
describe("guards that had no test", () => {
  const S = "slip.lines"
  const has: Expr = { every: { table: L, check: { has_match: { table: S } } } }
  const enough: Expr = { every: { table: L, check: { le: [{ col: "qty" }, { matched: { table: S, col: "qty" } }] } } }
  const one = table([{ item: "Pen", qty: 100 }])
  it("a match with a row that does not exist is not a match", () => {
    expect(verdict(has, { tables: { [L]: one, [S]: one }, matches: [match(L, S, [[9]])] })).toBe("not_sure")
  })
  it("two answers for the same row are not a match", () => {
    const matches = [match(L, S, [[0]]), match(L, S, [[]])]
    expect(verdict(has, { tables: { [L]: one, [S]: one }, matches })).toBe("not_sure")
  })
  it("a row that is named twice in one match is added once", () => {
    const tables = { [L]: one, [S]: table([{ item: "Pen", qty: 60 }]) }
    expect(verdict(enough, { tables, matches: [match(L, S, [[0, 0]])] })).toBe("problem")
  })
  it("an item is not surely absent while a name on either paper is hidden", () => {
    const hidden = table([{ item: unreadable, qty: 100 }])
    const matches = [match(L, S, [[]])]
    expect(verdict(has, { tables: { [L]: one, [S]: hidden }, matches })).toBe("not_sure")
    expect(verdict(has, { tables: { [L]: hidden, [S]: one }, matches })).toBe("not_sure")
  })
  it("two matched rows that say different things have no value", () => {
    const rule: Expr = { every: { table: L, check: { eq: [{ col: "item" }, { matched: { table: S, col: "item" } }] } } }
    const tables = { [L]: one, [S]: table([{ item: "Pen", qty: 1 }, { item: "Ink", qty: 1 }]) }
    expect(verdict(rule, { tables, matches: [match(L, S, [[0, 1]])] })).toBe("not_sure")
  })
  it("a date against a list with words is not sure, not a problem", () => {
    expect(verdict({ in: [f("from"), c(["soon"])] }, { cells: { "form.from": "2026-03-01" } })).toBe("not_sure")
  })
  it("one third times three is one", () => {
    expect(verdict({ ge: [{ mul: [{ div: [f("asked"), c(3)] }, c(3)] }, c(1)] }, { cells: { "form.asked": 1 } })).toBe("pass")
  })
  it("a difference in days counts for dates", () => {
    const cells = { "form.from": "2026-03-03", "form.until": "2026-03-01" }
    expect(verdict({ le: [f("from"), f("until")], allow: { abs: 2 } }, { cells })).toBe("pass")
    expect(verdict({ le: [f("from"), f("until")], allow: { abs: 1 } }, { cells })).toBe("problem")
  })
  it("puts the value on the paper before the fixed value", () => {
    expect(check(def({ ge: [c(5), f("asked")] }), { cells: { "form.asked": 6 } }).reason).toBe("Days asked for is 6, more than 5.")
  })
  test.each<["number" | "date" | "boolean", string, string | number | boolean | null]>([
    ["number", "(50", null],
    ["number", "1234567890123456", null],
    ["number", "0,500", 0.5],
    ["date", "12/31/2026", "2026-12-31"],
    ["date", "04/04/2026", "2026-04-04"],
    ["date", "5 Ju 2026", null],
    ["boolean", "not present", false],
  ])("%s %j is %s", (type, source, value) => expect(parseCell(type, "found", source).value).toBe(value))

  it("shows a paper that cannot be read among the examples", () => {
    expect(examples(def({ le: [f("asked"), c(5)] })).map((x) => x.verdict)).toContain("not_sure")
  })
  const deep = (n: number): Expr => (n ? { not: deep(n - 1) } : { le: [f("asked"), c(5)] })
  test.each<[string, unknown]>([
    ["more steps inside each other than any real rule", deep(40)],
    ["a list compared with a list", { eq: [c(["a"]), c(["a"])] }],
    ["percent allowed between dates", { eq: [f("from"), f("until")], allow: { pct: 5 } }],
    ["a number looked for in a list of texts", { in: [f("asked"), c(["5"])] }],
    ["nothing read from the papers", { eq: [c(1), c(1)] }],
  ])("refuses %s", (_name, formula) => expect(validateDefinition(def(formula as Expr)).ok).toBe(false))
})
