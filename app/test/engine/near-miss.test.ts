/** Sums that come out right on some example papers and are off on a good one: the question the person is asked. */
import * as fc from "fast-check"
import { describe, expect, it } from "vitest"
import { nearMisses, suggestChecks } from "@shared/helper"
import type { Example, ExtraAmount } from "@shared/helper-types"
import type { Cell, Verdict, WorkflowDefinition } from "@shared/types"

const extra = (
  name: string,
  label: string,
  kind: ExtraAmount["kind"]
): ExtraAmount => ({
  field: { name: `receipt.${name}`, type: "money", description: label },
  label,
  kind,
})
const SUB = extra("sub", "SUBTOTAL", "subtotal")
const TAX = extra("tax", "TAX 10%", "tax")
const save = (kind: ExtraAmount["kind"]) => extra("save", "MEMBER SAVE", kind)

const RULE: WorkflowDefinition = {
  name: "Receipts",
  sentence: "The total is at most 55,000.",
  documents: [
    { key: "receipt", label: "Receipt", description: "A shop receipt" },
  ],
  fields: [
    { name: "receipt.total", type: "money", description: "Total to pay" },
  ],
  formula: { le: [{ field: "receipt.total" }, { const: 55_000 }] },
  actions: [],
}

const cell = (v: number | null): Cell =>
  v === null
    ? { status: "missing", value: null, source: null }
    : { status: "found", value: v, source: String(v) }

function paper(
  testId: string,
  expected: Verdict,
  sub: number,
  tax: number,
  saved: number | null,
  total: number,
  kind: ExtraAmount["kind"] = "other"
): Example {
  return {
    testId,
    name: testId,
    expected,
    today: "2026-12-30",
    matches: [],
    answers: [],
    extras: [SUB, TAX, save(kind)],
    readings: {
      cells: {
        "receipt.sub": cell(sub),
        "receipt.tax": cell(tax),
        "receipt.save": cell(saved),
        "receipt.total": cell(total),
      },
      tables: {},
      missingDocuments: [],
    },
  }
}
const samples = (kind: ExtraAmount["kind"] = "other") => [
  paper("one", "pass", 40_000, 4_000, null, 44_000, kind),
  paper("two", "problem", 53_000, 5_300, null, 58_300, kind),
  paper("three", "pass", 50_000, 4_500, -5_000, 49_500, kind),
]

describe("near misses", () => {
  it("names the sum that is off on the third sample receipt, and the amount of that size", () => {
    expect(suggestChecks(RULE, samples())).toEqual([])
    expect(nearMisses(RULE, samples())).toEqual([
      {
        id: "near:receipt.sub receipt.tax receipt.total",
        sentence: "Subtotal plus tax equals the total",
        fits: ["one", "two"],
        misses: [
          { testId: "three", difference: 5_000, candidates: ["receipt.save"] },
        ],
      },
    ])
  })

  it("asks nothing once the amount is a discount: the sum that fits all three is offered", () => {
    const examples = samples("discount")
    expect(nearMisses(RULE, examples)).toEqual([])
    expect(suggestChecks(RULE, examples)[0]).toMatchObject({
      fits: ["one", "two", "three"],
      misfits: [],
    })
  })

  it("says nothing of a paper marked as a problem that does not add up", () => {
    const examples = [
      ...samples().slice(0, 2),
      paper("bad", "problem", 1_000, 100, null, 9_999),
    ]
    expect(nearMisses(RULE, examples)).toEqual([])
  })

  it("does not ask about a sum seen on one paper only", () => {
    const examples = samples()
    expect(nearMisses(RULE, [examples[0]!, examples[2]!])).toEqual([])
  })

  it("does not ask when the difference is unexplained and only one good paper fits", () => {
    const examples = [
      ...samples().slice(0, 2),
      paper("odd", "pass", 50_000, 4_500, -700, 49_500),
    ]
    expect(nearMisses(RULE, examples)).toEqual([])
    const more = [
      ...examples,
      paper("four", "pass", 20_000, 2_000, null, 22_000),
    ]
    expect(nearMisses(RULE, more)[0]!.misses).toEqual([
      { testId: "odd", difference: 5_000, candidates: [] },
    ])
  })

  it("holds on random receipts", () => {
    const money = fc.integer({ min: 1, max: 100_000 })
    const receipt = fc.record({
      sub: money,
      tax: money,
      saved: fc.option(money),
      off: fc.constantFrom(0, 0, 7),
      expected: fc.constantFrom<Verdict>("pass", "problem"),
    })
    void fc.assert(
      fc.property(
        fc.array(receipt, { minLength: 1, maxLength: 3 }),
        (drawn) => {
          const examples = drawn.map((r, i) =>
            paper(
              `${i}`,
              r.expected,
              r.sub,
              r.tax,
              r.saved,
              r.sub + r.tax - (r.saved ?? 0) + r.off
            )
          )
          const found = nearMisses(RULE, examples)
          expect(found.length).toBeLessThanOrEqual(2)
          for (const near of found) {
            expect(near.fits.length).toBeGreaterThanOrEqual(2)
            for (const miss of near.misses) {
              const r = drawn[Number(miss.testId)]!
              expect(r.expected).toBe("pass")
              expect(miss.difference).toBe((r.saved ?? 0) - r.off)
              expect(miss.difference).not.toBe(0)
              expect(miss.candidates).toEqual(
                r.saved !== null && Math.abs(miss.difference) === r.saved
                  ? ["receipt.save"]
                  : []
              )
            }
          }
          // A question and an offer never come for the same sum
          if (found.length) expect(suggestChecks(RULE, examples)).toEqual([])
        }
      ),
      { seed: Number(process.env.SEED ?? 7), numRuns: 200 }
    )
  })
})
