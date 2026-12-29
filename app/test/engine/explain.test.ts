import { describe, expect, it, test } from "vitest"
import { examples, explain } from "@shared/explain"
import { c, def, expectNumber, expectPlain, f } from "./helpers"
import { ALL, leave, rental } from "./workflows"

describe.each(Object.entries(ALL))("%s workflow", (_name, d) => {
  it("is explained in plain sentences", () => {
    const lines = explain(d)
    expect(lines.length).toBeGreaterThan(0)
    for (const line of lines) {
      expect(line.trim()).not.toBe("")
      expectPlain(line, d)
    }
  })
  it("has 2 to 4 different examples with a verdict", () => {
    const list = examples(d)
    expect(list.length).toBeGreaterThanOrEqual(2)
    expect(list.length).toBeLessThanOrEqual(4)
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
})
