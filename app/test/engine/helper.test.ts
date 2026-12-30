/** The rule helper: sums that hold on example papers, rules tried on them, and wrong copies of them. */
import * as fc from "fast-check"
import { describe, expect, it } from "vitest"
import { evaluate } from "@shared/engine"
import { explain } from "@shared/explain"
import { borrowedNumbers, loosened, suggestChecks, tryBroken, tryRule } from "@shared/helper"
import type { Example, ExtraAmount } from "@shared/helper-types"
import type { Cell, Expr, Field, Verdict, WorkflowDefinition } from "@shared/types"
import { validateDefinition } from "@shared/validate"
import { parseCell } from "@shared/values"

// ---------------------------------------------------------------- building blocks
const money = (name: string, description: string) =>
  ({ name: `receipt.${name}`, type: "money", description }) as const
const extra = (name: string, description: string, kind: ExtraAmount["kind"]): ExtraAmount => ({
  field: money(name, description), label: description, kind,
})
const SUBTOTAL = extra("subtotal", "Subtotal before tax", "subtotal")
const TAX = extra("tax", "Tax amount", "tax")
const SERVICE = extra("service", "Service charge", "service")
const DISCOUNT = extra("discount", "Member discount", "discount")
const TOTAL = money("total", "Total to pay")
const ITEMS: Field = {
  name: "receipt.items", type: "table", description: "Items bought", itemColumn: "item",
  columns: [
    { name: "item", type: "text", description: "item" },
    { name: "amount", type: "money", description: "amount for the line" },
  ],
}

const rule = (formula: Expr, fields: Field[] = [TOTAL], sentence = "The total is at most the limit"): WorkflowDefinition => ({
  name: "Receipts", sentence, documents: [{ key: "receipt", label: "Receipt", description: "A shop receipt" }],
  fields, formula, actions: [],
})
const atMost = (n: number): Expr => ({ le: [{ field: "receipt.total" }, { const: n }] })
const SIMPLE = rule(atMost(55_000))

/** A number is printed with commas, "-" is not printed, "?" cannot be read. */
const cell = (v: number | "-" | "?"): Cell =>
  v === "-" ? { status: "missing", value: null, source: null }
    : v === "?" ? { status: "unreadable", value: null, source: null }
      : { status: "found", value: v, source: v.toLocaleString("en-US") }

function paper(
  testId: string,
  expected: Verdict,
  amounts: Record<string, number | "-" | "?">,
  extras: ExtraAmount[] = [SUBTOTAL, TAX],
  items?: (number | "-")[],
  complete = true
): Example {
  return {
    testId, name: testId, expected, extras, today: "2026-12-30", matches: [], answers: [],
    readings: {
      cells: Object.fromEntries(Object.entries(amounts).map(([k, v]) => [`receipt.${k}`, cell(v)])),
      tables: items
        ? { "receipt.items": { complete, rows: items.map((n, i) => ({ item: { status: "found", value: `Item ${i + 1}`, source: `Item ${i + 1}` }, amount: cell(n) })) } }
        : {},
      missingDocuments: [],
    },
  }
}

const verdicts = (def: WorkflowDefinition, examples: Example[]) => tryRule(def, examples).map((t) => t.verdict)

// ---------------------------------------------------------------- the example of the plan
const PLAN = [
  paper("one", "pass", { subtotal: 40_000, tax: 4_000, total: 44_000 }),
  paper("two", "problem", { subtotal: 53_000, tax: 5_300, total: 58_300 }),
]
const THIRD = paper("three", "pass", { subtotal: 50_000, discount: 5_000, tax: 4_500, total: 49_500 }, [SUBTOTAL, TAX, DISCOUNT])
const AGAIN = paper("four", "pass", { subtotal: 20_000, tax: 2_000, total: 22_000 })

describe("suggested checks", () => {
  it("offers subtotal plus tax when two good papers show it, and keeps the person's rule", () => {
    const examples = [...PLAN, AGAIN]
    const [first, ...rest] = suggestChecks(SIMPLE, examples)
    expect(rest).toEqual([])
    expect(first).toMatchObject({
      sentence: "Subtotal plus tax equals the total. A receipt without subtotal or tax will be “not sure”",
      fits: ["one", "two", "four"],
      misfits: [],
    })
    const def = first!.definition
    expect(validateDefinition(def).ok).toBe(true)
    expect(def.fields.map((f) => f.name)).toEqual(["receipt.total", "receipt.subtotal", "receipt.tax"])
    expect(def.sentence).toBe("The total is at most the limit. Subtotal plus tax equals the total. A receipt without subtotal or tax will be “not sure”.")
    expect(explain(def)).toEqual([
      "The papers pass when all of these are true.",
      "Total to pay is not more than 55,000.",
      "Subtotal before tax plus tax amount is equal to total to pay.",
      "If something that decides the answer cannot be read clearly, the answer is “not sure”.",
    ])
    expect(verdicts(def, examples)).toEqual(["pass", "problem", "pass"])
  })

  it("does not offer a sum seen on one good paper only", () => {
    expect(suggestChecks(SIMPLE, PLAN)).toEqual([])
  })

  it("never offers a sum that makes a good paper worse", () => {
    for (const bad of [
      // does not add up
      THIRD,
      // the tax cannot be read
      paper("blurred", "pass", { subtotal: 1_000, tax: "?", total: 1_100 }),
    ])
      expect(suggestChecks(SIMPLE, [...PLAN, AGAIN, bad]).map((s) => s.sentence)).toEqual([])
  })

  it("takes a printed discount off", () => {
    // Every paper is asked for the same amounts, and says when one is not printed
    const examples = [...[...PLAN, AGAIN].map((x) => paper(x.testId, x.expected, {}, [SUBTOTAL, TAX, DISCOUNT])), THIRD]
    for (const [i, x] of [...PLAN, AGAIN].entries())
      examples[i]!.readings.cells = { ...x.readings.cells, "receipt.discount": cell("-") }
    const found = suggestChecks(SIMPLE, examples)
    expect(found[0]!.sentence).toBe("Subtotal plus tax, minus discount, equals the total (discount only when printed). A receipt without subtotal or tax will be “not sure”")
    expect(verdicts(found[0]!.definition, examples)).toEqual(["pass", "problem", "pass", "pass"])
  })

  it("counts an amount that is not on every paper only when printed", () => {
    const examples = [
      paper("a", "pass", { subtotal: 40_000, tax: 4_000, total: 44_000 }),
      paper("b", "pass", { subtotal: 30_000, tax: "-", total: 30_000 }),
      paper("c", "pass", { subtotal: "-", tax: "-", total: 12_000 }),
      paper("d", "problem", { subtotal: 1_000, tax: 100, total: 9_999 }),
    ]
    const [s] = suggestChecks(SIMPLE, examples)
    expect(s!.sentence).toBe("Subtotal plus tax equals the total (subtotal and tax only when printed)")
    expect(verdicts(s!.definition, examples)).toEqual(["pass", "pass", "pass", "problem"])
    // c has no subtotal, so it says nothing about the sum either way
    expect(s).toMatchObject({ fits: ["a", "b"], misfits: ["d"] })
  })

  it("names a tax and a service charge together", () => {
    const extras = [SUBTOTAL, TAX, SERVICE]
    const examples = [
      paper("a", "pass", { subtotal: 100_000, tax: 10_000, service: 5_000, total: 115_000 }, extras),
      paper("b", "pass", { subtotal: 40_000, tax: 4_000, service: "-", total: 44_000 }, extras),
    ]
    const found = suggestChecks(rule(atMost(200_000)), examples)
    expect(found.map((s) => s.sentence)).toEqual(["Subtotal plus tax, plus service charge, equals the total (service charge only when printed). A receipt without subtotal or tax will be “not sure”"])
    expect(explain(found[0]!.definition)).toHaveLength(5)
  })

  it("offers nothing that the rule already checks, and nothing twice", () => {
    const fields = [ITEMS, TOTAL]
    const itemised = [
      paper("a", "pass", { subtotal: 40_000, tax: 4_000, total: 44_000 }, [SUBTOTAL, TAX], [25_000, 15_000]),
      paper("b", "pass", { subtotal: 20_000, tax: 2_000, total: 22_000 }, [SUBTOTAL, TAX], [20_000]),
    ]
    const def = rule({ and: [atMost(55_000), { le: [{ sum: { table: "receipt.items", col: "amount" } }, { const: 55_000 }] }] }, fields)
    const found = suggestChecks(def, itemised)
    // "items plus tax make the total" follows from the two smaller sums
    expect(found.map((s) => s.sentence)).toEqual(["The items add up to the subtotal. A receipt without subtotal will be “not sure”", "Subtotal plus tax equals the total. A receipt without subtotal or tax will be “not sure”"])
    for (const s of found) {
      expect(suggestChecks(s.definition, itemised).map((x) => x.sentence)).not.toContain(s.sentence)
    }
    expect(suggestChecks(suggestChecks(found[0]!.definition, itemised)[0]!.definition, itemised)).toEqual([])
  })

  it("adds up the items when the receipt has no subtotal", () => {
    const examples = [
      paper("a", "pass", { total: 40_000 }, [], [25_000, 15_000]),
      paper("b", "pass", { total: 20_000 }, [], [20_000]),
    ]
    const found = suggestChecks(rule(atMost(55_000), [ITEMS, TOTAL]), examples)
    expect(found.map((s) => s.sentence)).toEqual(["The items add up to the total"])
  })
})

// ---------------------------------------------------------------- trying rules
describe("trying a rule", () => {
  it("says for every paper whether the answer is the one the person marked", () => {
    expect(tryRule(SIMPLE, PLAN)).toEqual([
      { testId: "one", verdict: "pass", expected: "pass", agrees: true },
      { testId: "two", verdict: "problem", expected: "problem", agrees: true },
    ])
  })

  it("finds the bad papers that a changed rule lets through", () => {
    expect(loosened(SIMPLE, rule(atMost(60_000)), PLAN)).toEqual(["two"])
    expect(loosened(SIMPLE, rule(atMost(50_000)), PLAN)).toEqual([])
    expect(loosened(rule(atMost(60_000)), rule(atMost(70_000)), PLAN)).toEqual([])
  })

  it("breaks the papers: the simple rule lets the subtotal pass as the total, the new one does not", () => {
    const examples = [...PLAN, AGAIN]
    const [s] = suggestChecks(SIMPLE, examples)
    const broken = tryBroken(SIMPLE, s!.definition, examples).filter((b) => b.testId === "two")
    expect(broken).toEqual([
      { testId: "two", what: "the subtotal 53,000 as the total", before: "pass", after: "problem" },
      // Tax is on every example, so a paper without it is not believed
      { testId: "two", what: "the paper cut off under the subtotal: 53,000 read as the total, no tax", before: "pass", after: "not_sure" },
    ])
  })

  it("lets a cut-off paper through only when some example has no tax", () => {
    const examples = [...PLAN, AGAIN, paper("untaxed", "pass", { subtotal: 30_000, tax: "-", total: 30_000 })]
    const [s] = suggestChecks(SIMPLE, examples)
    // Said honestly: with tax only counted when printed, a cut photo still gets through
    expect(tryBroken(SIMPLE, s!.definition, examples)).toContainEqual(
      { testId: "two", what: "the paper cut off under the subtotal: 53,000 read as the total, no tax", before: "pass", after: "pass" }
    )
  })

  it("leaves a forgotten last item to a rule that adds up", () => {
    const examples = [paper("a", "pass", { total: 40_000 }, [], [25_000, 15_000]), paper("b", "pass", { total: 20_000 }, [], [12_000, 8_000])]
    const before = rule(atMost(55_000), [ITEMS, TOTAL])
    const [s] = suggestChecks(before, examples)
    expect(tryBroken(before, s!.definition, examples)).toContainEqual(
      { testId: "a", what: "the last item 15,000 left out", before: "pass", after: "problem" }
    )
  })

  it("skips copies that are not really wrong", () => {
    const examples = [paper("a", "pass", { subtotal: 40_000, tax: "-", total: 40_000 }, [SUBTOTAL, TAX], [40_000, 0])]
    expect(tryBroken(rule(atMost(55_000), [ITEMS, TOTAL]), SIMPLE, examples)).toEqual([])
  })
})

// ---------------------------------------------------------------- numbers
describe("borrowed numbers", () => {
  const examples = [paper("a", "pass", { subtotal: 50_000, tax: 5_000, total: 55_000 })]
  const def = rule({ and: [atMost(55_000), { eq: [{ field: "receipt.total" }, { const: 5_000 }], allow: { abs: 50_000, pct: 1 } }, atMost(100)] })

  it("names numbers read from a paper that the person never typed", () => {
    expect(borrowedNumbers(def, examples, ["at most the usual"])).toEqual([55_000, 5_000, 50_000])
    expect(borrowedNumbers(rule(atMost(54_000)), examples, [])).toEqual([])
  })

  it("counts every way of writing a number as typed", () => {
    for (const text of ["55.000", "55,000", "55 000", "55k", "55 thousand", "Rp 55000."])
      expect(borrowedNumbers(SIMPLE, examples, [text]), text).toEqual([])
    expect(borrowedNumbers(SIMPLE, examples, ["5.500", "550000"])).toEqual([55_000])
  })
})

// ---------------------------------------------------------------- real readings
/**
 * Saved readings of six clear receipts: eval/results/better_rules/03-elaborate-results.jsonl, ids in
 * eval/better_rules/manifest.json. Only the numbers. The receipts are from CORD (Park et al., 2019), CC BY 4.0.
 * [id, subtotal, tax, total, item amounts (null: no price printed), item list complete]
 */
const CORD: [string, string, string, string, (string | null)[], boolean][] = [
  ["U_V22", "280,000", "28,000", "308,000", ["280,000", null, null], true],
  ["U_V37", "63,636", "6,364", "70,000", ["13,636", "50,000"], false],
  ["U_V61", "7,500", "750", "8,250", ["4,500", "3,000"], true],
  ["U_V88", "154,545", "15,455", "170,000", ["154,545", null, null, null, null, null, null, null, null, null, null], true],
  ["U_V92", "20,909", "2,091", "23,000", ["20,000", "909"], true],
  ["U_T27", "56,000", "5,600", "61,600", ["33,000", "23,000"], true],
]
const printedAs = (text: string | null): Cell =>
  text === null ? cell("-") : parseCell("money", "found", text, "dot")
const real: Example[] = CORD.map(([testId, subtotal, tax, total, items, complete]) => {
  const x = paper(testId, "pass", {}, [SUBTOTAL, TAX], [], complete)
  x.readings.cells = { "receipt.subtotal": printedAs(subtotal), "receipt.tax": printedAs(tax), "receipt.total": printedAs(total) }
  x.readings.tables["receipt.items"]!.rows = items.map((n, i) => ({
    item: { status: "found", value: `Item ${i + 1}`, source: `Item ${i + 1}` }, amount: printedAs(n),
  }))
  return x
})

describe("on saved readings of real receipts", () => {
  const before = rule(atMost(400_000), [ITEMS, TOTAL])

  it("offers subtotal plus tax, and not the item sum that makes good receipts not sure", () => {
    const found = suggestChecks(before, real)
    expect(found.map((s) => s.sentence)).toEqual(["Subtotal plus tax equals the total. A receipt without subtotal or tax will be “not sure”"])
    expect(found[0]!.fits).toEqual(real.map((x) => x.testId))
    expect(verdicts(found[0]!.definition, real)).toEqual(real.map(() => "pass"))
  })

  it("stops every subtotal read as the total", () => {
    const [s] = suggestChecks(before, real)
    const copies = tryBroken(before, s!.definition, real).filter((b) => b.what.startsWith("the subtotal"))
    expect(copies).toHaveLength(6)
    expect(copies.map((b) => [b.before, b.after])).toEqual(copies.map(() => ["pass", "problem"]))
  })
})

// ---------------------------------------------------------------- made-up cases
describe("whatever the papers say", () => {
  const amount = fc.oneof(
    { weight: 16, arbitrary: fc.constantFrom(0, 1, 2, 3, 4, 5) },
    { weight: 1, arbitrary: fc.constantFrom("-" as const, "?" as const) }
  )
  const example = fc
    .record({
      expected: fc.constantFrom<Verdict>("pass", "pass", "pass", "problem", "not_sure"),
      subtotal: amount, tax: amount, service: amount, extra: amount,
      // Mostly the sum of the others, so that there is something to find
      total: fc.option(amount, { freq: 6, nil: null }),
      items: fc.array(fc.oneof(fc.constantFrom(0, 1, 2, 3), fc.constant("-" as const)), { minLength: 1, maxLength: 3 }),
      complete: fc.constantFrom(true, true, true, false),
    })
    .map(({ expected, items, complete, total, extra: other, ...parts }) => {
      const n = (v: number | "-" | "?") => (typeof v === "number" ? v : 0)
      const sum = n(parts.subtotal) + n(parts.tax) + n(parts.service)
      return paper("x", expected, { ...parts, other, total: total ?? sum },
        [SUBTOTAL, TAX, SERVICE, extra("other", "Tax free sum", "other")], items, complete)
    })
  const cases = fc.record({ examples: fc.array(example, { minLength: 2, maxLength: 4 }), limit: fc.integer({ min: 0, max: 12 }) })

  it("a suggestion never makes a good paper worse, and never passes what the rule alone did not", () => {
    let offered = 0
    void fc.assert(
      fc.property(cases, ({ examples, limit }) => {
        const before = rule(atMost(limit), [ITEMS, TOTAL])
        for (const s of suggestChecks(before, examples)) {
          offered++
          expect(validateDefinition(s.definition).ok).toBe(true)
          for (const x of examples) {
            const [was, is] = [evaluate(before, x).verdict, evaluate(s.definition, x).verdict]
            if (is === "pass") expect(was).toBe("pass")
            if (x.expected === "pass" && was === "pass") expect(is).toBe("pass")
          }
          expect(loosened(before, s.definition, examples)).toEqual([])
          for (const b of tryBroken(before, s.definition, examples))
            if (b.after === "pass") expect(b.before).toBe("pass")
        }
      }),
      { seed: Number(process.env.SEED ?? 7), numRuns: 3000 }
    )
    // Otherwise this test would prove nothing
    expect(offered).toBeGreaterThan(50)
  }, 60_000)
})
