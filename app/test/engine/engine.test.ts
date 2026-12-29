import { describe, expect, it, test } from "vitest"
import type { Expr, Tolerance, ValueExpr, Verdict } from "@shared/types"
import { ambiguous, answer, c, check, def, expectNumber, f, found, match, missing, table, unreadable, verdict, type Papers } from "./helpers"

const P = "pass", X = "problem", U = "not_sure"
const col = (name: string): { col: string } => ({ col: name })
const L = "form.lines", S = "slip.lines"

describe("three-valued logic", () => {
  const papers: Papers = { cells: { "form.asked": 5, "form.allowed": unreadable } }
  const T: Expr = { ge: [f("asked"), c(1)] }
  const F: Expr = { ge: [f("asked"), c(1000)] }
  const N: Expr = { ge: [f("allowed"), c(1)] }
  test.each<[string, Expr, Verdict]>([
    ["true", T, P],
    ["false", F, X],
    ["unknown", N, U],
    ["and: true true", { and: [T, T] }, P],
    ["and: true false", { and: [T, F] }, X],
    ["and: true unknown", { and: [T, N] }, U],
    ["and: unknown false", { and: [N, F] }, X],
    ["and: false unknown", { and: [F, N] }, X],
    ["or: false false", { or: [F, F] }, X],
    ["or: false true", { or: [F, T] }, P],
    ["or: unknown true", { or: [N, T] }, P],
    ["or: false unknown", { or: [F, N] }, U],
    ["not true", { not: T }, X],
    ["not false", { not: F }, P],
    ["not unknown", { not: N }, U],
    ["if true then true", { if: [T, T] }, P],
    ["if true then false", { if: [T, F] }, X],
    ["if true then unknown", { if: [T, N] }, U],
    ["if false then false", { if: [F, F] }, P],
    ["if false then unknown", { if: [F, N] }, P],
    ["if unknown then true", { if: [N, T] }, P],
    ["if unknown then false", { if: [N, F] }, U],
    ["nested", { and: [{ or: [F, { not: F }] }, { if: [T, { not: N }] }] }, U],
  ])("%s", (_name, formula, want) => expect(verdict(formula, papers)).toBe(want))
})

describe("comparing numbers", () => {
  test.each<["eq" | "ne" | "lt" | "le" | "gt" | "ge", [number, Verdict][]]>([
    ["eq", [[9, X], [10, P], [11, X]]],
    ["ne", [[9, P], [10, X], [11, P]]],
    ["lt", [[9, P], [10, X], [11, X]]],
    ["le", [[9, P], [10, P], [11, X]]],
    ["gt", [[9, X], [10, X], [11, P]]],
    ["ge", [[9, X], [10, P], [11, P]]],
  ])("%s against 10", (op, cases) => {
    const formula = { [op]: [f("asked"), f("allowed")] } as unknown as Expr
    for (const [n, want] of cases) expect(verdict(formula, { cells: { "form.asked": n, "form.allowed": 10 } }), `${n} ${op} 10`).toBe(want)
    for (const [name, cell] of Object.entries({ missing, unreadable, ambiguous })) {
      expect(verdict(formula, { cells: { "form.asked": cell, "form.allowed": 10 } }), `${name} on the left`).toBe(U)
      expect(verdict(formula, { cells: { "form.asked": 10, "form.allowed": cell } }), `${name} on the right`).toBe(U)
    }
  })
  it("allows negative numbers", () => expect(verdict({ lt: [f("asked"), c(0)] }, { cells: { "form.asked": -5 } })).toBe(P))
})

describe("tolerance", () => {
  test.each<[string, "eq" | "ne" | "lt" | "le" | "gt" | "ge", number, number, Tolerance, Verdict]>([
    ["abs, on the edge", "eq", 105, 100, { abs: 5 }, P],
    ["abs, below", "eq", 95, 100, { abs: 5 }, P],
    ["abs, just outside", "eq", 105.01, 100, { abs: 5 }, X],
    ["pct, on the edge", "eq", 105, 100, { pct: 5 }, P],
    ["pct is of the right side", "eq", 100, 95, { pct: 5 }, X],
    ["pct of a negative right side", "eq", -105, -100, { pct: 5 }, P],
    ["abs and pct are added", "eq", 107, 100, { abs: 2, pct: 5 }, P],
    ["abs and pct, just outside", "eq", 107.01, 100, { abs: 2, pct: 5 }, X],
    ["exact edge with decimals", "eq", 1.1, 1, { abs: 0.1 }, P],
    ["le inside", "le", 102, 100, { abs: 2 }, P],
    ["le outside", "le", 103, 100, { abs: 2 }, X],
    ["ge inside", "ge", 98, 100, { abs: 2 }, P],
    ["ge outside", "ge", 97, 100, { abs: 2 }, X],
    ["lt inside", "lt", 101, 100, { abs: 2 }, P],
    ["gt inside", "gt", 99, 100, { abs: 2 }, P],
    ["ne is the opposite of eq", "ne", 101, 100, { abs: 2 }, X],
    ["ne outside", "ne", 103, 100, { abs: 2 }, P],
  ])("%s: %s %d %d", (_name, op, a, b, allow, want) => {
    const formula = { [op]: [f("asked"), f("allowed")], allow } as unknown as Expr
    expect(verdict(formula, { cells: { "form.asked": a, "form.allowed": b } })).toBe(want)
  })
})

describe("arithmetic is exact", () => {
  test.each<[string, ValueExpr, number]>([
    ["0.1 + 0.2", { add: [c(0.1), c(0.2)] }, 0.3],
    ["0.3 - 0.1", { sub: [c(0.3), c(0.1)] }, 0.2],
    ["1.1 x 1.1", { mul: [c(1.1), c(1.1)] }, 1.21],
    ["4.35 x 100", { mul: [c(4.35), c(100)] }, 435],
    ["1.005 x 1000", { mul: [c(1.005), c(1000)] }, 1005],
    ["0.3 / 0.1", { div: [c(0.3), c(0.1)] }, 3],
    ["1 / 4", { div: [c(1), c(4)] }, 0.25],
    ["three numbers added", { add: [c(1), c(2), c(3)] }, 6],
    ["three numbers multiplied", { mul: [c(2), c(3), c(4)] }, 24],
    ["large money", { add: [c(123456789.12), c(0.01)] }, 123456789.13],
    ["min", { min: [c(3), c(-1), c(2)] }, -1],
    ["max", { max: [c(3), c(-1), c(2)] }, 3],
    ["inside each other", { sub: [{ mul: [c(10), c(0.18)] }, { div: [c(9), c(5)] }] }, 0],
  ])("%s", (_name, value, want) => {
    const cells = { "form.price": want }
    for (const op of ["eq", "le", "ge"]) expect(verdict({ [op]: [value, f("price")] } as unknown as Expr, { cells }), op).toBe(P)
    expect(verdict({ gt: [value, f("price")] }, { cells }), "gt").toBe(X)
  })
  it("still sees a difference in the sixth place", () => {
    expect(verdict({ eq: [f("price"), c(1)] }, { cells: { "form.price": 1.000001 } })).toBe(X)
  })
  test.each<[string, ValueExpr]>([
    ["division by zero", { div: [c(5), f("asked")] }],
    ["zero divided by zero", { div: [f("asked"), f("asked")] }],
    ["adding a missing value", { add: [c(1), f("allowed")] }],
    ["subtracting a missing value", { sub: [c(1), f("allowed")] }],
    ["multiplying a missing value by zero", { mul: [c(0), f("allowed")] }],
    ["min with a missing value", { min: [c(1), f("allowed")] }],
    ["max with a missing value", { max: [c(1), f("allowed")] }],
    ["adding text", { add: [c(1), f("city")] }],
  ])("%s is not sure", (_name, value) => {
    const cells = { "form.asked": 0, "form.allowed": missing, "form.city": "Pune" }
    expect(verdict({ ge: [value, c(0)] }, { cells })).toBe(U)
    expect(verdict({ lt: [value, c(0)] }, { cells })).toBe(U)
  })
})

describe("text, lists, yes/no and mismatched types", () => {
  const cells = { "form.city": "  new   DELHI ", "form.office": "New Delhi", "form.asked": 5, "form.from": "2026-03-01", "form.signed": true }
  test.each<[string, Expr, Verdict]>([
    ["eq ignores case and repeated spaces", { eq: [f("city"), f("office")] }, P],
    ["eq with other words", { eq: [f("city"), c("Mumbai")] }, X],
    ["ne ignores case and repeated spaces", { ne: [f("city"), f("office")] }, X],
    ["in a list", { in: [f("city"), c(["Pune", "New Delhi"])] }, P],
    ["not in a list", { in: [f("city"), c(["Pune", "Mumbai"])] }, X],
    ["part of a name is not in the list", { in: [f("city"), c(["New Delhi South"])] }, X],
    ["in, value missing", { in: [f("until"), c(["Pune"])] }, U],
    ["contains", { contains: [f("office"), c("delhi")] }, P],
    ["contains ignores repeated spaces", { contains: [f("city"), c("new delhi")] }, P],
    ["does not contain", { contains: [f("office"), c("pune")] }, X],
    ["contains, value missing", { contains: [f("until"), c("pune")] }, U],
    ["boolean equals a constant", { eq: [f("signed"), c(true)] }, P],
    ["text against number", { eq: [f("city"), c(5)] }, U],
    ["ne: text against number", { ne: [f("city"), c(5)] }, U],
    ["date against number", { gt: [f("from"), f("asked")] }, U],
    ["date against words", { eq: [f("from"), c("soon")] }, U],
    ["boolean against number", { eq: [f("signed"), c(1)] }, U],
  ])("%s", (_name, formula, want) => expect(verdict(formula, { cells: { ...cells, "form.until": missing } })).toBe(want))
})

describe("dates", () => {
  test.each<[string, string, string, number]>([
    ["same day", "2026-03-01", "2026-03-01", 0],
    ["next day", "2026-03-01", "2026-03-02", 1],
    ["backwards", "2026-03-10", "2026-03-01", -9],
    ["over a leap day", "2028-02-28", "2028-03-01", 2],
    ["over a clock change", "2026-03-28", "2026-03-30", 2],
    ["a whole year", "2026-01-01", "2027-01-01", 365],
  ])("days: %s", (_name, from, until, n) => {
    const cells = { "form.from": from, "form.until": until }
    expect(verdict({ eq: [{ days: [f("from"), f("until")] }, c(n)] }, { cells })).toBe(P)
  })
  test.each<[string, Expr, Verdict]>([
    ["later than", { gt: [f("until"), f("from")] }, P],
    ["earlier than", { lt: [f("until"), f("from")] }, X],
    ["equal to a written date", { eq: [f("from"), c("2026-09-30")] }, P],
    ["before a written date", { le: [f("until"), c("2026-10-01")] }, X],
    ["today is given from outside", { eq: [{ days: [{ today: true }, f("from")] }, c(107)] }, P],
    ["not after today", { le: [f("from"), { today: true }] }, X],
    ["days with an unreadable date", { ge: [{ days: [f("from"), { field: "form.none" }] }, c(0)] }, U],
    ["days with a number", { ge: [{ days: [f("from"), f("asked")] }, c(0)] }, U],
  ])("%s", (_name, formula, want) => {
    const cells = { "form.from": "2026-09-30", "form.until": "2026-10-02", "form.none": unreadable, "form.asked": 3 }
    expect(verdict(formula, { cells, today: "2026-06-15" })).toBe(want)
  })
})

describe("present, missing, is_true", () => {
  test.each([
    ["found", found("x"), P, X],
    ["missing", missing, X, P],
    ["unreadable", unreadable, U, U],
    ["ambiguous", ambiguous, U, U],
  ] as const)("%s", (_name, cell, present, absent) => {
    expect(verdict({ present: { field: "form.city" } }, { cells: { "form.city": cell } })).toBe(present)
    expect(verdict({ missing: { field: "form.city" } }, { cells: { "form.city": cell } })).toBe(absent)
  })
  test.each([["yes", found(true), P], ["no", found(false), X], ["missing", missing, U], ["unreadable", unreadable, U]] as const)(
    "is_true: %s", (_name, cell, want) => expect(verdict({ is_true: { field: "form.signed" } }, { cells: { "form.signed": cell } })).toBe(want),
  )
  it("work on columns", () => {
    const tables = { [L]: table([{ item: "Pen", checked: true }, { item: "Ink", checked: false }]) }
    expect(verdict({ every: { table: L, check: { present: col("item") } } }, { tables })).toBe(P)
    expect(verdict({ every: { table: L, check: { is_true: col("checked") } } }, { tables })).toBe(X)
  })
})

describe("odd data never throws and is not sure", () => {
  test.each<[string, Expr, Papers]>([
    ["a field that was never read", { present: { field: "form.city" } }, {}],
    ["missing, on a field that was never read", { missing: { field: "form.city" } }, {}],
    ["comparing a field that was never read", { ge: [f("asked"), c(1)] }, {}],
    ["a table that was never read", { every: { table: L, check: { present: col("item") } } }, {}],
    ["a column that was never read", { every: { table: L, check: { ge: [col("qty"), c(0)] } } }, { tables: { [L]: table([{ item: "Pen" }]) } }],
    ["a broken date", { ge: [{ days: [f("from"), f("until")] }, c(0)] }, { cells: { "form.from": "2026-99-99", "form.until": "2026-01-01" } }],
    ["a value of the wrong type", { ge: [f("asked"), c(1)] }, { cells: { "form.asked": "five" } }],
    ["a match with a row that does not exist", { every: { table: L, check: { le: [col("qty"), { matched: { table: S, col: "qty" } }] } } },
      { tables: { [L]: table([{ item: "Pen", qty: 1 }]), [S]: table([{ item: "Pen", qty: 1 }]) }, matches: [match(L, S, [[99]])] }],
  ])("%s", (_name, formula, papers) => expect(verdict(formula, papers)).toBe(U))
})

describe("a paper that was not sent", () => {
  const heavy: Expr = { ge: [{ field: "slip.weight" }, c(1)] }
  const good: Expr = { ge: [f("asked"), c(1)] }
  const bad: Expr = { ge: [f("asked"), c(1000)] }
  const papers: Papers = { cells: { "form.asked": 5, "slip.weight": missing }, tables: { [S]: table([], false) }, notSent: ["slip"] }
  test.each<[string, Expr, Verdict]>([
    ["compared", heavy, U],
    ["present: the paper was needed and is not there", { present: { field: "slip.weight" } }, X],
    ["with a passing part", { and: [good, heavy] }, U],
    ["with a definite false elsewhere", { and: [heavy, bad] }, X],
    ["its table, every", { every: { table: S, check: { present: col("item") } } }, U],
    ["its table, count", { eq: [{ count: { table: S } }, c(0)] }, U],
  ])("%s", (_name, formula, want) => {
    const got = check(def(formula), papers)
    expect(got.verdict).toBe(want)
    const texts = got.findings.filter((x) => x.verdict !== P).map((x) => x.text.toLowerCase())
    expect(texts.some((t) => t.includes("weighing slip")), "a finding names the paper").toBe(true)
  })
  test.each<[string, Expr, Verdict]>([
    ["missing holds", { missing: { field: "slip.weight" } }, P],
    ["the other side of or passes", { or: [good, heavy] }, P],
    ["only needed above a limit that is not reached", { if: [{ gt: [f("asked"), c(10)] }, { present: { field: "slip.weight" } }] }, P],
    ["needed above a limit that is reached", { if: [{ gt: [f("asked"), c(3)] }, { present: { field: "slip.weight" } }] }, X],
  ])("a rule that does not depend on it still decides: %s", (_name, formula, want) => {
    expect(check(def(formula), papers).verdict).toBe(want)
  })
})

describe("tables: every and some", () => {
  const atMost10: Expr = { le: [col("qty"), c(10)] }
  const T = { item: "Pen", qty: 5 }, F = { item: "Ink", qty: 50 }, N = { item: "Cap", qty: unreadable }
  test.each<[string, Record<string, string | number | typeof unreadable>[], boolean, Verdict, Verdict]>([
    ["all true", [T, { item: "Nib", qty: 6 }], true, P, P],
    ["one false", [T, F], true, X, P],
    ["all false", [F, { item: "Nib", qty: 60 }], true, X, X],
    ["true and unknown", [T, N], true, U, P],
    ["false and unknown", [N, F], true, X, U],
    ["no rows", [], true, U, U],
    ["incomplete, all true", [T], false, U, P],
    ["incomplete, one false", [T, F], false, X, P],
    ["incomplete, all false", [F], false, X, U],
    ["incomplete, no rows", [], false, U, U],
    ["repeated row, all true", [T, T], true, U, P],
    ["repeated row, then a false one", [T, T, F], true, X, P],
    ["repeated row, all false", [F, F], true, X, U],
    ["same row again but not next to it", [T, { item: "Nib", qty: 6 }, T], true, P, P],
    ["same item with another quantity", [T, { item: "Pen", qty: 6 }], true, P, P],
  ])("%s", (_name, rows, complete, every, some) => {
    const tables = { [L]: table(rows, complete) }
    expect(verdict({ every: { table: L, check: atMost10 } }, { tables }), "every").toBe(every)
    expect(verdict({ some: { table: L, check: atMost10 } }, { tables }), "some").toBe(some)
  })
  it("quantity x price that differs from the amount is only a problem when the formula asks", () => {
    const tables = { [L]: table([{ item: "Pen", qty: 2, cost: 999 }]) }
    expect(verdict({ every: { table: L, check: atMost10 } }, { tables })).toBe(P)
  })
})

describe("tables: sum and count", () => {
  const sum: ValueExpr = { sum: { table: L, col: "cost" } }
  const sumTicked: ValueExpr = { sum: { table: L, col: "cost", where: { is_true: col("checked") } } }
  const count: ValueExpr = { count: { table: L } }
  const countTicked: ValueExpr = { count: { table: L, where: { is_true: col("checked") } } }
  const A = { item: "Pen", cost: 0.1, checked: true }, B = { item: "Ink", cost: 0.2, checked: true }, C = { item: "Cap", cost: 7, checked: false }
  test.each<[string, ValueExpr, Record<string, string | number | boolean | typeof unreadable>[], boolean, number | "unknown"]>([
    ["sum", sum, [A, B, C], true, 7.3],
    ["sum is exact", sum, [A, B], true, 0.3],
    ["sum with a negative row", sum, [C, { item: "Refund", cost: -2 }], true, 5],
    ["sum where", sumTicked, [A, B, C], true, 0.3],
    ["sum where no row fits", sumTicked, [C], true, 0],
    ["sum with a hidden cost", sum, [A, { ...B, cost: unreadable }], true, "unknown"],
    ["sum where: a hidden cost in a row that does not count", sumTicked, [A, { ...C, cost: unreadable }], true, 0.1],
    ["sum where: not known if a row counts", sumTicked, [A, { ...B, checked: unreadable }], true, "unknown"],
    ["sum without rows", sum, [], true, "unknown"],
    ["sum of an incomplete table", sum, [A, B], false, "unknown"],
    ["sum with a repeated row", sum, [A, A], true, "unknown"],
    ["count", count, [A, B, C], true, 3],
    ["count where", countTicked, [A, B, C], true, 2],
    ["count where no row fits", countTicked, [C], true, 0],
    ["count where: not known if a row counts", countTicked, [A, { ...B, checked: unreadable }], true, "unknown"],
    ["count without rows", count, [], true, "unknown"],
    ["count of an incomplete table", count, [A, B], false, "unknown"],
    ["count with a repeated row", count, [A, A], true, "unknown"],
  ])("%s", (_name, value, rows, complete, want) => {
    const tables = { [L]: table(rows, complete) }
    if (want === "unknown") {
      expect(verdict({ ge: [value, c(0)] }, { tables })).toBe(U)
      expect(verdict({ lt: [value, c(0)] }, { tables })).toBe(U)
    } else {
      expect(verdict({ eq: [value, c(want)] }, { tables })).toBe(P)
      expect(verdict({ ne: [value, c(want)] }, { tables })).toBe(X)
    }
  })
  it("max of an incomplete sum is not sure", () => {
    expect(verdict({ ge: [{ max: [sum, c(1)] }, c(0)] }, { tables: { [L]: table([A], false) } })).toBe(U)
  })
})

describe("rows that name the same item on another paper", () => {
  const has: Expr = { every: { table: L, check: { has_match: { table: S } } } }
  const enough: Expr = { every: { table: L, check: { le: [col("qty"), { matched: { table: S, col: "qty" } }] } } }
  const pen = { item: "Pen", qty: 100 }, ink = { item: "Ink", qty: 5 }
  const got = (...q: (number | typeof unreadable)[]) => q.map((qty, i) => ({ item: `Pen lot ${i + 1}`, qty }))

  test.each<[string, ReturnType<typeof got>, boolean, Parameters<typeof match>[2] | "no matching", Verdict]>([
    ["sure match", got(100), true, [[0]], P],
    ["sure match in an incomplete table", got(100), false, [[0]], P],
    ["no match in a complete table", got(100), true, [[]], X],
    ["no match in an incomplete table", got(100), false, [[]], U],
    ["no match because nothing was read", got(), true, [[]], U],
    ["unsure match", got(100), true, [{ unsure: [0] }], U],
    ["unsure that nothing matches", got(100), true, [{ unsure: [] }], U],
    ["matching was never done", got(100), true, "no matching", U],
  ])("has_match: %s", (_name, rows, complete, pairs, want) => {
    const tables = { [L]: table([pen]), [S]: table(rows, complete) }
    expect(verdict(has, { tables, matches: pairs === "no matching" ? [] : [match(L, S, pairs)] })).toBe(want)
  })

  test.each<[string, ReturnType<typeof got>, Parameters<typeof match>[2], Verdict]>([
    ["enough", got(100), [[0]], P],
    ["too little", got(90), [[0]], X],
    ["one item in two rows, together enough", got(60, 40), [[0, 1]], P],
    ["one item in two rows, together too little", got(60, 30), [[0, 1]], X],
    ["one of two rows is hidden", got(60, unreadable), [[0, 1]], U],
    ["hidden", got(unreadable), [[0]], U],
    ["unsure match, enough", got(100), [{ unsure: [0] }], U],
    ["unsure match, too little", got(90), [{ unsure: [0] }], U],
    ["no match has no value", got(100), [[]], U],
  ])("matched: %s", (_name, rows, pairs, want) => {
    const tables = { [L]: table([pen]), [S]: table(rows) }
    expect(verdict(enough, { tables, matches: [match(L, S, pairs)] })).toBe(want)
  })

  it("matched: a received row printed twice in a row is not proof of a second delivery", () => {
    const tables = { [L]: table([pen]), [S]: table([{ item: "Pen", qty: 50 }, { item: "Pen", qty: 50 }]) }
    expect(verdict(enough, { tables, matches: [match(L, S, [[0, 1]])] })).toBe(U)
  })
  test.each([["enough for both", 200], ["too little for one", 50]])("matched: a row used by two rows makes both not sure, %s", (_name, qty) => {
    const tables = { [L]: table([pen, ink]), [S]: table([{ item: "Pen", qty }]) }
    expect(verdict(enough, { tables, matches: [match(L, S, [[0], [0]])] })).toBe(U)
  })
  test.each([["enough so far", 100], ["too little so far", 90]])("matched: rows may be hidden on an incomplete table, so its values are not certain, %s", (_name, qty) => {
    const tables = { [L]: table([pen]), [S]: table([{ item: "Pen", qty }], false) }
    expect(verdict(enough, { tables, matches: [match(L, S, [[0]])] })).toBe(U)
  })
  it("a row that the matching left out is not sure", () => {
    const tables = { [L]: table([pen, ink]), [S]: table([{ item: "Pen", qty: 100 }]) }
    expect(verdict(has, { tables, matches: [match(L, S, [[0]])] })).toBe(U)
  })
  it("uses the matching of the right pair of tables", () => {
    const tables = { [L]: table([pen, ink]), [S]: table([{ item: "Ink", qty: 5 }, { item: "Pen", qty: 100 }]) }
    const wrongWay = match(S, L, [[0], [1]])
    expect(verdict(enough, { tables, matches: [wrongWay, match(L, S, [[1], [0]])] })).toBe(P)
  })
})

describe("ask", () => {
  const formula: Expr = { ask: { id: "pets", documents: ["form"], question: "Are pets allowed?" } }
  test.each([["yes", P], ["no", X], ["not_sure", U]] as const)("%s", (a, want) => {
    const got = check(def(formula), { answers: [answer("pets", a)] })
    expect(got.verdict).toBe(want)
    if (want !== P) expect(got.findings.find((x) => x.text === got.reason)?.opinion).toBe(true)
  })
  it("no answer is not sure", () => expect(verdict(formula, {})).toBe(U))
  it("an answer to another question does not count", () => expect(verdict(formula, { answers: [answer("smoking", "yes")] })).toBe(U))
  it("findings of ordinary checks are not opinions", () => {
    const got = check(def({ and: [formula, { le: [f("asked"), c(1)] }] }), { cells: { "form.asked": 5 }, answers: [answer("pets", "yes")] })
    expect(got.findings.find((x) => x.verdict === X)?.opinion).not.toBe(true)
  })
})

describe("the reason", () => {
  it("gives the description and both values", () => {
    const got = check(def({ le: [f("asked"), f("allowed")] }), { cells: { "form.asked": 12, "form.allowed": 7 } })
    expect(got.reason.toLowerCase()).toContain("days asked for")
    expectNumber(got.reason, 12)
    expectNumber(got.reason, 7)
    expect(got.findings.find((x) => x.text === got.reason)?.refs).toEqual(expect.arrayContaining(["form.asked", "form.allowed"]))
  })
  it("names the item and both values, and points at the row", () => {
    const got = check(def({ every: { table: L, check: { le: [col("qty"), { matched: { table: S, col: "qty" } }] } } }), {
      tables: { [L]: table([{ item: "Pen", qty: 3 }, { item: "Cement bag", qty: 100 }]), [S]: table([{ item: "Cement", qty: 90 }, { item: "Pen", qty: 3 }]) },
      matches: [match(L, S, [[1], [0]])],
    })
    expect(got.verdict).toBe(X)
    expect(got.reason).toContain("Cement bag")
    expect(got.reason).not.toContain("Pen")
    expectNumber(got.reason, 100)
    expectNumber(got.reason, 90)
    expect(got.findings.find((x) => x.text === got.reason)?.refs).toContain("form.lines[1].qty")
  })
  it("puts a problem before a doubt, whatever the order in the formula", () => {
    const doubt: Expr = { ge: [f("price"), c(1)] }, problem: Expr = { le: [f("asked"), c(4)] }
    for (const and of [[doubt, problem], [problem, doubt]]) {
      const got = check(def({ and }), { cells: { "form.price": unreadable, "form.asked": 5 } })
      expect(got.reason.toLowerCase()).toContain("days asked for")
    }
  })
  it("says which value could not be used", () => {
    const got = check(def({ ge: [f("price"), c(1)] }), { cells: { "form.price": unreadable } })
    expect(got.reason.toLowerCase()).toContain("agreed price")
  })
})
