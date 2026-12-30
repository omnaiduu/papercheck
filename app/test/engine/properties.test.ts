/**
 * What must hold for every rule and every paper, tried on thousands of made-up ones.
 * The cases come from a fixed seed, so a failure repeats, and it prints the smallest case that fails.
 */
import * as fc from "fast-check"
import { describe, expect, it } from "vitest"
import { asksNeeded, fieldsUsed, matchesNeeded, walk } from "@shared/derive"
import { evaluate } from "@shared/engine"
import { examples, explain } from "@shared/explain"
import type { EvaluationInput, Expr, FieldType, MatchSet, Verdict } from "@shared/types"
import { validateDefinition } from "@shared/validate"
import { dayToIso, fromExact, numberStyle, parseCell, sharedUnit, toExact, unitOf } from "@shared/values"
import type { Model } from "../../worker/model"
import { matchRows, mergePages, type PageReading } from "../../worker/reader"
import { COMPARE, TABLES, compared, condition, formula, holds, inWords, papers, ruleOf, value, type Pair } from "./arbitraries"
import { c, check, def, expectPlain, found, match, table, unreadable } from "./helpers"

const answer = (e: Expr, input: EvaluationInput): Verdict => evaluate(ruleOf(e), input).verdict
const VERDICTS: Verdict[] = ["pass", "problem", "not_sure"]
const flip = (v: Verdict): Verdict => (v === "pass" ? "problem" : v === "problem" ? "pass" : v)
const withRule = (depth: number) =>
  fc.tuple(formula(depth), papers).map(([e, p]) => ({ rule: inWords(e), formula: e, ...p }))

describe("the decision", () => {
  /** A sure answer with parts hidden must be the answer without them hidden. */
  function sameAnswer(e: Expr, { full, seen }: Pair, verdict: Verdict) {
    if (verdict === "not_sure") return
    const right = answer(e, full)
    // Some doubts are about what is on the paper: two rows that are the same, or two that claim one item.
    // Where a whole row was out of sight, or an unsure match no longer names it, nobody can have them
    const lost = TABLES.some((t) => seen.readings.tables[t]!.rows.length < full.readings.tables[t]!.rows.length) ||
      seen.matches.some((m) => m.pairs.some((p) => !p.sure))
    if (!(lost && right === "not_sure")) expect(verdict, "the answer with hidden parts is the answer without").toBe(right)
  }

  it("never gives another sure answer when less can be read", async () => {
    const count = { pass: 0, problem: 0, not_sure: 0 }
    const RULES = 4000
    await holds(withRule(3), ({ formula: e, full, seen }) => {
      const { readings, ...rest } = seen
      // `check` also looks at the reason and the findings
      const { verdict } = check(ruleOf(e), { ...rest, cells: readings.cells, tables: readings.tables })
      count[verdict]++
      sameAnswer(e, { full, seen }, verdict)
    }, RULES)
    // Otherwise this test would prove nothing
    for (const n of Object.values(count)) expect(n).toBeGreaterThan(RULES / 20)
  })

  // Made-up rules seldom ask about matching rows in the ways that matter, so these ask nothing else
  it("never gives another sure answer about matching rows when less can be read", async () => {
    const paired = TABLES.flatMap((table) => {
      const other = TABLES.find((t) => t !== table)!
      const checks: Expr[] = [
        { has_match: { table: other } }, { not: { has_match: { table: other } } },
        ...COMPARE.map((op) => compared(op, [{ col: "n" }, { matched: { table: other, col: "n" } }])),
      ]
      return checks.flatMap((c): Expr[] => [{ every: { table, check: c } }, { some: { table, check: c } }])
    })
    const cases = fc.record({ formula: fc.constantFrom(...paired), pair: papers })
    await holds(cases, ({ formula: e, pair }) => sameAnswer(e, pair, answer(e, pair.seen)), 4000)
  })

  it("follows the laws of and, or, not, if, every and some", async () => {
    const parts = fc.record({ a: condition(null, 2), b: condition(null, 2), row: condition("a.rows", 1), input: papers.map((p) => p.seen) })
    await holds(parts, ({ a, b, row, input }) => {
      const same = (what: string, x: Expr, y: Expr) => expect(answer(x, input), what).toBe(answer(y, input))
      const table = "a.rows"
      expect(answer({ not: a }, input), "not").toBe(flip(answer(a, input)))
      same("or", { or: [a, b] }, { not: { and: [{ not: a }, { not: b }] } })
      same("if", { if: [a, b] }, { or: [{ not: a }, b] })
      same("order", { and: [a, b] }, { and: [b, a] })
      same("every", { every: { table, check: row } }, { not: { some: { table, check: { not: row } } } })
      const [x, y] = [answer(a, input), answer(b, input)]
      const both = [x, y].includes("problem") ? "problem" : [x, y].includes("not_sure") ? "not_sure" : "pass"
      expect(answer({ and: [a, b] }, input), "and").toBe(both)
    }, 600)
  })

  it("compares in a way that fits together, and a margin only makes a rule milder", async () => {
    const cases = fc.record({ a: value(null, 1), b: value(null, 1), abs: fc.integer({ min: 1, max: 3 }), input: papers.map((p) => p.full) })
    await holds(cases, ({ a, b, abs, input }) => {
      const is = (op: (typeof COMPARE)[number], margin = 0) => answer(compared(op, [a, b], margin), input)
      expect(is("lt"), "less is not at least").toBe(flip(is("ge")))
      expect(is("gt"), "more is not at most").toBe(flip(is("le")))
      expect(is("ne"), "different is not equal").toBe(flip(is("eq")))
      if (is("eq") === "pass") expect([is("le"), is("ge")], "equal is at most and at least").toEqual(["pass", "pass"])
      for (const op of COMPARE.filter((o) => o !== "ne"))
        if (is(op) === "pass") expect(is(op, abs), `${op} with a margin`).toBe("pass")
      if (is("ne", abs) === "pass") expect(is("ne")).toBe("pass")
    }, 500)
  })

  it("does not depend on the order of the rows", async () => {
    await holds(withRule(3), ({ formula: e, seen }) => {
      const turned = structuredClone(seen)
      const { tables } = turned.readings
      const last = (table: string) => tables[table]!.rows.length - 1
      for (const t of Object.values(tables)) t.rows.reverse()
      turned.matches = seen.matches.map(({ from, to, pairs }): MatchSet => ({
        from, to, pairs: pairs.map((p) => ({ ...p, from: last(from) - p.from, to: p.to.map((r) => last(to) - r) })),
      }))
      expect(answer(e, turned)).toBe(answer(e, seen))
    }, 2000)
  })

  it("needs only the values and matches that it says it needs", async () => {
    await holds(withRule(3), ({ formula: e, full }) => {
      const rule = ruleOf(e)
      const { cells, tables } = full.readings
      const asked: EvaluationInput = { ...full, readings: { cells: {}, tables: {}, missingDocuments: [] } }
      for (const f of fieldsUsed(rule)) {
        if (f.type !== "table") asked.readings.cells[f.name] = cells[f.name]!
        else asked.readings.tables[f.name] = {
          complete: true,
          // The other columns stay under another name, because they tell two rows apart
          rows: tables[f.name]!.rows.map((r) => Object.fromEntries(
            Object.entries(r).map(([col, cell]) => [f.columns.some((x) => x.name === col) ? col : `not asked ${col}`, cell]))),
        }
      }
      const needed = matchesNeeded(rule)
      asked.matches = full.matches.filter((m) => needed.some((n) => n.from === m.from && n.to === m.to))
      expect(answer(e, asked)).toBe(answer(e, full))
    }, 1000)
  })

  it("adds up amounts to the cent", async () => {
    const cents = fc.uniqueArray(fc.integer({ min: -99_999_999, max: 99_999_999 }), { minLength: 1, maxLength: 12 })
    await holds(cents.map((list) => ({ list })), ({ list }) => {
      const right = list.reduce((a, b) => a + b, 0)
      const rows = list.map((n, i) => ({ item: found(`Thing ${i}`), cost: found(n / 100) }))
      const totalIs = (n: number) => evaluate(
        def({ eq: [{ sum: { table: "form.lines", col: "cost" } }, c(n / 100)] }),
        { readings: { cells: {}, tables: { "form.lines": { rows, complete: true } }, missingDocuments: [] }, matches: [], answers: [], today: "2026-01-01" }
      ).verdict
      expect([totalIs(right), totalIs(right + 1), totalIs(right - 1)]).toEqual(["pass", "problem", "problem"])
    }, 500)
  })

  it("answers whatever the readings look like", async () => {
    const odd = fc.record({
      status: fc.constantFrom("found", "found", "missing", "unreadable", "ambiguous", "new"), value: fc.oneof(fc.anything({ maxDepth: 1, maxKeys: 2 }), fc.double(), fc.string()), source: fc.oneof(fc.string(), fc.constant(null)),
    })
    const list = fc.array(fc.dictionary(fc.constantFrom("item", "n", "m"), odd), { maxLength: 3 })
    const pair = fc.record({ from: fc.integer({ min: -1, max: 4 }), to: fc.array(fc.integer({ min: -1, max: 4 }), { maxLength: 2 }), sure: fc.boolean() })
    const input = fc.record({
      today: fc.constantFrom("2026-01-01", "today", ""),
      readings: fc.record({
        cells: fc.dictionary(fc.constantFrom("a.x", "a.y", "b.x", "a.from", "a.city", "a.signed"), odd),
        tables: fc.dictionary(fc.constantFrom("a.rows", "b.rows"), fc.record({ rows: list, complete: fc.boolean() })),
        missingDocuments: fc.subarray(["a", "b", "c"]),
      }),
      matches: fc.array(fc.record({ from: fc.constantFrom("a.rows", "b.rows"), to: fc.constantFrom("a.rows", "b.rows"), pairs: fc.array(pair, { maxLength: 4 }) }), { maxLength: 2 }),
      answers: fc.constant([]),
    }) as unknown as fc.Arbitrary<EvaluationInput>
    await holds(fc.record({ formula: formula(3), input }), ({ formula: e, input }) => {
      const got = evaluate(ruleOf(e), input)
      expect(VERDICTS).toContain(got.verdict)
      expect(got.reason).not.toBe("")
    }, 600)
  })
})

describe("saving a rule", () => {
  /** A good rule with some parts of its JSON replaced, as a model that slips would write it. */
  const piece = fc.oneof(
    fc.jsonValue({ maxDepth: 1 }),
    condition("a.rows", 1), value("b.rows", 1),
    fc.constantFrom("a.x", "a.y", "a.city", "a.rows", "b.rows", "n", "item", 2, true),
    fc.constantFrom<unknown>(
      { and: [] }, { or: [] }, { not: {} }, { today: false }, { const: [] }, { const: null }, { sum: {} }, { count: { table: "a.x" } },
      { present: { field: "a.signed" } }, { field: "a.rows" }, { col: "n" }, { matched: { table: "b.rows", col: "n" } }, { eq: 1 },
      { every: { table: "a.rows" } }, { ask: { id: "new", documents: ["b"], question: "Is it new?" } }, "table"
    )
  )
  const spoiled = fc.tuple(formula(2), fc.array(fc.tuple(fc.nat(), piece), { minLength: 1, maxLength: 2 })).map(([e, changes]) => {
    const rule = { rule: structuredClone(ruleOf(e)) as unknown }
    for (const [n, value] of changes) {
      const spots: [object, string][] = []
      const visit = (x: unknown) => {
        if (typeof x === "object" && x !== null) for (const k of Object.keys(x)) { spots.push([x, k]); visit(x[k as keyof typeof x]) }
      }
      visit((rule.rule as { formula?: unknown })?.formula)
      if (n % 5 === 0 || !spots.length) visit(rule)
      const [at, key] = spots[n % spots.length]!
      Object.assign(at, { [key]: structuredClone(value) })
    }
    return rule
  })

  it("never breaks on a bad rule, and what it accepts can be used", async () => {
    let accepted = 0
    await holds(spoiled, ({ rule }) => {
      const result = validateDefinition(rule)
      if (!result.ok) {
        expect(result.errors.join("")).not.toBe("")
        return
      }
      accepted++
      const input: EvaluationInput = { readings: { cells: {}, tables: {}, missingDocuments: [] }, matches: [], answers: [], today: "2026-01-01" }
      evaluate(result.definition, input)
      fieldsUsed(result.definition)
      explain(result.definition)
      examples(result.definition)
    }, 1800)
    expect(accepted).toBeGreaterThan(40)
  })

  it("asks every question that is in the rule", async () => {
    const ask = fc.record({
      id: fc.constantFrom("q1", "q2"), documents: fc.constantFrom<string[]>(["a"], ["b"], ["a", "b"], ["b", "a"]), question: fc.constantFrom("Is it fine?", "Is it new?"),
    }).map((q): Expr => ({ ask: q }))
    const rules = fc.array(fc.oneof(ask, ask.map((not): Expr => ({ not }))), { minLength: 1, maxLength: 3 }).map((and) => ({ formula: { and } }))
    await holds(rules, ({ formula: e }) => {
      if (!validateDefinition(ruleOf(e)).ok) return
      const key = (q: { id: string; documents: string[]; question: string }) => JSON.stringify([q.id, q.question, [...q.documents].sort()])
      const asked = asksNeeded(ruleOf(e)).map(key)
      walk(e, null, (n) => { if ("ask" in n) expect(asked).toContain(key(n.ask)) })
    }, 1000)
  })
})

describe("the rule in words", () => {
  it("says every rule and its examples in plain words", async () => {
    await holds(formula(2).map((e) => ({ formula: e })), ({ formula: e }) => {
      const rule = ruleOf(e)
      for (const line of explain(rule)) expectPlain(line, rule)
      const made = examples(rule)
      expect(made.length).toBeGreaterThanOrEqual(1)
      expect(made.length).toBeLessThanOrEqual(5)
      expect(new Set(made.map((x) => x.description)).size, "no example is there twice").toBe(made.length)
      for (const { description } of made) expectPlain(description, rule)
    }, 180)
  })

  /** One small change to a rule: the kind of difference that a person must be able to see in the words. */
  const SWAPS: Record<string, string> = {
    and: "or", or: "and", every: "some", some: "every", present: "missing", missing: "present", min: "max", max: "min",
    add: "mul", mul: "add", sub: "div", div: "sub", eq: "ne", ne: "eq", lt: "le", le: "lt", gt: "ge", ge: "gt", x: "y",
    "a.x": "a.y", "a.y": "b.x", "b.x": "a.x", n: "m", m: "n", "a.rows": "b.rows", "b.rows": "a.rows", "a.from": "b.until",
  }
  type Json = Record<string, unknown>
  function changesOf(e: Expr): Expr[] {
    const made: Expr[] = []
    const visit = (at: Json, key: string, root: Json) => {
      /** Makes one change in place, keeps a copy, and undoes it. */
      const tryOut = (changed: unknown) => {
        const before = at[key]
        at[key] = changed
        made.push(structuredClone(root.e) as Expr)
        at[key] = before
      }
      const now = at[key]
      if (typeof now === "number") tryOut(now + 1)
      if (typeof now === "string" && SWAPS[now]) tryOut(SWAPS[now])
      if (typeof now !== "object" || now === null) return
      const node = now as Json
      if (Array.isArray(now)) {
        if (now.length === 2) tryOut([now[1], now[0]])
      } else {
        const op = Object.keys(node)[0]!
        const { [op]: arg, ...rest } = node
        if (SWAPS[op]) tryOut({ [SWAPS[op]]: arg, ...rest })
        if ("allow" in rest) tryOut({ [op]: arg })
        if (op === "not" || op === "taken_off") tryOut(arg)
        if (typeof arg === "object" && arg !== null && "where" in arg) tryOut({ [op]: { ...arg, where: undefined } })
        // (a or b) and c becomes a or (b and c)
        if (Array.isArray(arg) && typeof arg[0] === "object") {
          const [inner, ...others] = arg as [Json, ...unknown[]]
          const innerOp = Object.keys(inner)[0]!
          const parts = inner[innerOp]
          if (Array.isArray(parts) && parts.length === 2 && op in SWAPS && innerOp in SWAPS)
            tryOut({ [innerOp]: [parts[0], { [op]: [parts[1], ...others] }] })
        }
      }
      for (const k of Object.keys(node)) visit(node, k, root)
    }
    const root = { e: structuredClone(e) }
    visit(root, "e", root)
    return made.filter((x) => validateDefinition(ruleOf(x)).ok)
  }

  it("never says two rules in the same words when they decide differently", async () => {
    await holds(withRule(2), ({ rule, formula: e, full }) => {
      for (const changed of changesOf(e))
        if (inWords(changed) === rule)
          expect(answer(changed, full), `the same words, but ${JSON.stringify(changed)}`).toBe(answer(e, full))
    }, 1000)
  })
})

describe("printed text", () => {
  const group = (digits: string, by: string, indian: boolean) =>
    indian && digits.length > 3
      ? digits.slice(0, -3).replace(/\B(?=(\d\d)+$)/g, by) + by + digits.slice(-3)
      : digits.replace(/\B(?=(\d{3})+$)/g, by)
  const printed = fc.record({
    cents: fc.integer({ min: 0, max: 9_999_999_999 }), decimals: fc.constantFrom(0, 2), style: fc.constantFrom("dot" as const, "comma" as const),
    grouped: fc.constantFrom("no", "yes", "indian"), sign: fc.constantFrom("", "-", "()"), unit: fc.constantFrom("", "₹", "Rs. ", "USD ", "$", "€"),
  }).map(({ cents, decimals, style, grouped, sign, unit }) => {
    const [by, point] = style === "dot" ? [",", "."] : [".", ","]
    const whole = String(Math.floor(cents / 100))
    const rest = String(cents % 100).padStart(2, "0")
    const digits = (grouped === "no" ? whole : group(whole, by, grouped === "indian")) + (decimals ? point + rest : "")
    const size = Number(decimals ? `${whole}.${rest}` : whole)
    return { style, text: sign === "()" ? `(${unit}${digits})` : sign + unit + digits, value: sign && size ? -size : size }
  })
  it("reads a number back as it was printed when the style of the paper is known", async () => {
    await holds(printed, ({ text, style, value }) => {
      expect(parseCell("money", "found", text, style)).toEqual({ status: "found", value, source: text })
    }, 3000)
  })
  it("never takes a number for another one when the style is not known", async () => {
    let read = 0
    await holds(printed, ({ text, value }) => {
      const cell = parseCell("money", "found", text)
      if (cell.status !== "found") return
      read++
      expect(cell.value).toBe(value)
    }, 3000)
    expect(read).toBeGreaterThan(1500)
  })
  it("finds the style from the numbers of a paper, in any order", async () => {
    await holds(fc.array(printed.map((p) => p.text), { maxLength: 6 }).map((list) => ({ list })), ({ list }) => {
      expect(numberStyle([...list].reverse())).toBe(numberStyle(list))
    }, 1000)
  })
  it("never takes a day for another one", async () => {
    const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
    const FORMS: ((y: string, m: string, d: string) => string)[] = [
      (y, m, d) => `${y}-${m}-${d}`, (y, m, d) => `${d}/${m}/${y}`, (y, m, d) => `${d}-${m}-${y}`, (y, m, d) => `${d}.${m}.${y}`, (y, m, d) => `${m}/${d}/${y}`,
      (y, m, d) => `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}`, (y, m, d) => `${MONTHS[Number(m) - 1]} ${Number(d)}, ${y}`,
    ]
    const days = fc.record({ iso: fc.integer({ min: 0, max: 30_000 }).map(dayToIso), form: fc.nat(FORMS.length - 1) })
    await holds(days, ({ iso, form }) => {
      const [y, m, d] = iso.split("-") as [string, string, string]
      const cell = parseCell("date", "found", FORMS[form]!(y, m, d))
      const unclear = form > 0 && form < 5 && Number(d) <= 12 && d !== m
      expect(cell.value).toBe(unclear ? null : iso)
    }, 3000)
  })
  it("turns any text into a value of the right kind or into a doubt", async () => {
    const text = fc.oneof(fc.string({ unit: "binary" }), fc.string({ unit: fc.constantFrom(..."0123456789.,-/() $€kM%") }))
    const kinds: Record<FieldType, string> = { text: "string", number: "number", money: "number", date: "string", boolean: "boolean" }
    await holds(fc.record({ text, type: fc.constantFrom(...(Object.keys(kinds) as FieldType[])) }), ({ text, type }) => {
      const cell = parseCell(type, "found", text)
      expect(cell.source).toBe(text)
      expect([cell.status, cell.value === null ? null : typeof cell.value]).toEqual(cell.value === null ? ["ambiguous", null] : ["found", kinds[type]])
      if (typeof cell.value === "number") expect(fromExact(toExact(cell.value)!)).toBeCloseTo(cell.value, 5)
      const unit = unitOf(text)
      if (unit?.codes.length) expect(sharedUnit(unit, unit)).not.toBeNull()
    }, 4000)
  })
})

describe("joining tables", () => {
  const twoTables = def({ and: [
    { gt: [{ sum: { table: "form.lines", col: "qty" } }, c(0)] },
    { every: { table: "form.lines", check: { has_match: { table: "slip.lines" } } } }, { present: { field: "form.city" } },
  ] } as Expr)
  type Raw = { status: "found" | "unreadable"; value: string | null }
  const raw = (value: string): Raw => ({ status: "found", value })
  const page = (page: number, list: Record<string, Raw>[], complete: "yes" | "no" = "yes"): PageReading => ({
    document: "form", page, answer: { fields: { "form.city": raw("Pune") }, tables: { "form.lines": {
      rows: list, doubt: "", status: complete === "no" ? "unreadable" : list.length ? "found" : "missing",
    } } },
  })
  const lines = fc.uniqueArray(fc.nat(99), { minLength: 1, maxLength: 10 })
  const row = (n: number) => ({ item: raw(`Thing ${n}`), qty: raw(String(n + 1)) })

  it("puts the pages of a table together in order, and doubts them when they overlap", async () => {
    const cases = fc.record({ list: lines, cut: fc.nat(10), over: fc.nat(3), hide: fc.array(fc.nat(19), { maxLength: 4 }), swap: fc.boolean() })
    await holds(cases, ({ list, cut, over, hide, swap }) => {
      const at = Math.min(cut, list.length)
      const start = Math.max(0, at - over)
      const first = list.slice(0, at).map(row)
      const second = list.slice(start).map(row)
      // Hidden values must not hide the overlap. Without one they could look like it, and a doubt is right then
      const overlap = start < at && start < list.length
      if (overlap) for (const n of hide) {
        const r = second[Math.floor(n / 2)]
        if (r) r[n % 2 ? "qty" : "item"] = { status: "unreadable", value: null }
      }
      const pages = [page(1, first), page(2, second)]
      const got = mergePages(twoTables, swap ? pages.reverse() : pages).tables["form.lines"]!
      expect(got.complete, overlap ? "rows are there twice" : "every row is there once").toBe(!overlap)
      expect(got.rows).toHaveLength(first.length + second.length)
      if (!overlap) expect(got.rows.map((r) => r.item!.value)).toEqual(list.map((n) => `Thing ${n}`))
    }, 2000)
  })
  it("never calls a table complete when a page of it is not", async () => {
    await holds(fc.record({ list: lines, cut: fc.nat(10), bad: fc.constantFrom(1, 2), how: fc.constantFrom("part", "all") }), ({ list, cut, bad, how }) => {
      const pages = [page(1, list.slice(0, cut).map(row), bad === 1 ? "no" : "yes"), page(2, list.slice(cut).map(row), bad === 2 ? "no" : "yes")]
      if (how === "all") pages[bad - 1]!.answer = null
      expect(mergePages(twoTables, pages).tables["form.lines"]!.complete).toBe(false)
    }, 300)
  })
  // Found by the first property above. Here 8 and perhaps 7 more came for an order of 10
  it("is not sure of a matched amount while a row on the other side has no readable name", () => {
    const rule = def({ every: { table: "form.lines", check: { ge: [{ col: "qty" }, { matched: { table: "slip.lines", col: "qty" } }] } } } as Expr)
    const got = check(rule, {
      tables: { "form.lines": table([{ item: "Cement", qty: 10 }]), "slip.lines": table([{ item: "Cement", qty: 8 }, { item: unreadable, qty: 7 }]) },
      matches: [match("form.lines", "slip.lines", [[0]])],
    })
    expect(got.verdict).toBe("not_sure")
  })

  it("keeps only matches that point to real rows, once for each row", async () => {
    const names = fc.array(fc.constantFrom("Cement", "Sand", " ", ""), { maxLength: 4 })
    const matches = fc.array(fc.record({ from: fc.integer({ min: -1, max: 5 }), to: fc.array(fc.integer({ min: -1, max: 5 }), { maxLength: 3 }), sure: fc.boolean() }), { maxLength: 5 })
    const cases = fc.record({ from: names, to: names, matches })
    await holds(cases, async ({ from, to, matches }) => {
      const model: Model = { complete: () => Promise.resolve({ text: JSON.stringify({ matches }), finish: "stop" }) }
      const { pairs } = await matchRows(model, { from: "a", to: "b", fromNames: from, toNames: to })
      expect(new Set(pairs.map((p) => p.from)).size).toBe(pairs.length)
      for (const p of pairs) {
        expect(from[p.from]?.trim(), "a real row").toBeTruthy()
        for (const r of p.to) expect(to[r]?.trim(), "a real row on the other side").toBeTruthy()
        expect(matches.filter((m) => m.from === p.from + 1 && m.sure === p.sure)).toHaveLength(1)
      }
    }, 500)
  })
})
