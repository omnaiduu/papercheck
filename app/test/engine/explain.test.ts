import { describe, expect, it, test } from "vitest"
import { examples, explain } from "@shared/explain"
import { c, def, expectNumber, expectPlain, f } from "./helpers"
import { ALL, expense, leave, rental } from "./workflows"
import type { Expr, WorkflowDefinition } from "@shared/types"

describe.each(Object.entries(ALL))("%s workflow", (_name, d) => {
  it("is explained in plain sentences", () => {
    const lines = explain(d)
    expect(lines.length).toBeGreaterThan(0)
    for (const line of lines) {
      expect(line.trim()).not.toBe("")
      expectPlain(line, d)
    }
  })
  it("has 2 to 5 different examples with a verdict", () => {
    const list = examples(d)
    expect(list.length).toBeGreaterThanOrEqual(2)
    expect(list.length).toBeLessThanOrEqual(5)
    expect(new Set(list.map((x) => x.description)).size).toBe(list.length)
    for (const x of list) {
      expect(["pass", "problem", "not_sure"]).toContain(x.verdict)
      expect(x.description.trim()).not.toBe("")
      expectPlain(x.description, d)
    }
  })
})

describe("explain", () => {
  it("mentions what is read and the limits", () => {
    const text = explain(leave).join(" ").toLowerCase()
    expect(text).toContain("days requested")
    expect(text).toContain("employee signature")
    expectNumber(text, 7)
    expectNumber(text, 10)
  })
  it("says that a question is answered by AI", () => {
    const text = explain(rental).join(" ")
    expect(text).toMatch(/\bAI\b/)
    expect(text.toLowerCase()).toContain("keep a pet")
  })
  it("mentions a tolerance", () => {
    expectNumber(explain(def({ eq: [f("asked"), f("allowed")], allow: { pct: 3 } })).join(" "), 3)
  })
  it("tells opposite rules apart", () => {
    expect(explain(def({ le: [f("asked"), c(5)] }))).not.toEqual(explain(def({ ge: [f("asked"), c(5)] })))
  })
})

describe("examples", () => {
  test.each([
    ["at most", def({ le: [f("asked"), c(5)] })],
    ["at least", def({ ge: [f("asked"), c(5)] })],
    ["yes/no", def({ is_true: { field: "form.signed" } })],
  ])("a simple rule (%s) shows both a pass and a problem", (_name, d) => {
    const got = examples(d).map((x) => x.verdict)
    expect(got).toContain("pass")
    expect(got).toContain("problem")
  })

  /** The example that is a problem and names all of these. */
  const problemWith = (d: WorkflowDefinition, ...words: RegExp[]) =>
    examples(d).find((x) => x.verdict === "problem" && words.every((w) => w.test(x.description)))
  const badge = (formula: Expr): WorkflowDefinition => ({
    name: "Visitor badge", sentence: "Contractors need an escort.", actions: [],
    documents: [{ key: "badge", label: "Badge form", description: "A form for a visitor" }],
    fields: [
      { name: "badge.name", type: "text", description: "Visitor name" },
      { name: "badge.kind", type: "text", description: "Kind of visitor" },
      { name: "badge.escort", type: "text", description: "Name of the escort" },
      { name: "badge.pass", type: "text", description: "Safety pass number" },
      { name: "badge.signed", type: "boolean", description: "Host signature" },
    ],
    formula,
  })
  const kind = (is: string): Expr => ({ eq: [{ field: "badge.kind" }, { const: is }] })
  const there = (name: string): Expr => ({ present: { field: `badge.${name}` } })

  it("shows the case of an if in the middle of a rule", () => {
    const d = badge({ and: [there("name"), { if: [kind("Contractor"), there("escort")] }, { is_true: { field: "badge.signed" } }] })
    expect(problemWith(d, /contractor/i, /escort/i)).toBeDefined()
  })
  it("shows the case of each if", () => {
    const d = badge({ and: [
      there("name"),
      { if: [kind("Contractor"), there("escort")] },
      { if: [kind("Courier"), there("pass")] },
      { is_true: { field: "badge.signed" } },
    ] })
    expect(problemWith(d, /contractor/i, /escort/i)).toBeDefined()
    expect(problemWith(d, /courier/i, /safety pass/i)).toBeDefined()
    expect(examples(d).length).toBeLessThanOrEqual(5)
  })
  it("shows the case of an if inside another", () => {
    const d = badge({ and: [
      { if: [kind("Contractor"), { and: [there("escort"), { if: [{ is_true: { field: "badge.signed" } }, there("pass")] }] }] },
      there("name"),
    ] })
    expect(problemWith(d, /escort/i)).toBeDefined()
    expect(problemWith(d, /no safety pass|safety pass[^,]*(missing|not)/i)).toBeDefined()
  })
  it("shows the case of an if about rows", () => {
    const d: WorkflowDefinition = { ...expense, formula: { and: [...(expense.formula as { and: Expr[] }).and, { ge: [f("claim.total"), c(1)] }] } }
    expect(problemWith(d, /no receipt number/i)).toBeDefined()
  })
  it("never has more than 5, however many ifs there are", () => {
    const d = badge({ and: ["A", "B", "C", "D", "E", "F"].map((x) => ({ if: [kind(x), there("escort")] })) })
    expect(examples(d).length).toBeLessThanOrEqual(5)
  })
})
