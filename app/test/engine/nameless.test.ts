/** A row whose name cannot be read may be any item. No answer that such a row could change is sure. */
import { describe, expect, it } from "vitest"
import type { Cell, Expr } from "@shared/types"
import { check, def, match, table, ambiguous, missing, unreadable, type Papers } from "./helpers"

const nameless: [string, Cell][] = [["unreadable", unreadable], ["unclear", ambiguous], ["not there", missing]]
const lines = (c: Expr): Expr => ({ every: { table: "form.lines", check: c } })
const received = { matched: { table: "slip.lines", col: "qty" } }
const orderedEnough = def(lines({ ge: [{ col: "qty" }, received] }))
const onSlip = lines({ has_match: { table: "slip.lines" } })
/** One order line for Cement, matched with the first row of the slip. */
const papers = (ordered: number, second: Record<string, number | Cell | string>, first: number[] = [0]): Papers => ({
  tables: {
    "form.lines": table([{ item: "Cement", qty: ordered }]),
    "slip.lines": table([{ item: "Cement", qty: 8 }, second as Record<string, number | Cell>]),
  },
  matches: [match("form.lines", "slip.lines", [first])],
})

describe.each(nameless)("a searched row whose name is %s", (_, item) => {
  it("leaves an amount that it could change not sure, and says which row and paper", () => {
    const got = check(orderedEnough, papers(10, { item, qty: 7 }))
    expect(got.verdict).toBe("not_sure")
    expect(got.reason).toContain("row 2")
    expect(got.reason).toContain("weighing slip")
  })
  it("does not hide a problem that it cannot undo", () => {
    expect(check(orderedEnough, papers(5, { item, qty: 7 })).verdict).toBe("problem")
  })
  it("does not stop a pass that it cannot undo", () => {
    expect(check(orderedEnough, papers(20, { item, qty: 7 })).verdict).toBe("pass")
  })
  it("is not sure when its own amount cannot be read, because it could be a return", () => {
    expect(check(orderedEnough, papers(5, { item, qty: unreadable })).verdict).toBe("not_sure")
  })
  it("keeps a sure match", () => {
    expect(check(def(onSlip), papers(10, { item, qty: 7 })).verdict).toBe("pass")
  })
  it("leaves 'not found' not sure", () => {
    const got = check(def(onSlip), papers(10, { item, qty: 7 }, []))
    expect(got.verdict).toBe("not_sure")
    expect(got.reason).toContain("row 2")
  })
})

describe("a row without a name beside the one that is asked about", () => {
  // It may claim the same row of the slip, which would make the match not sure
  const two = (c: Expr) => check(def({ some: { table: "form.lines", check: c } }), {
    tables: { "form.lines": table([{ item: "Cement", qty: 10 }, { item: unreadable, qty: 1 }]), "slip.lines": table([{ item: "Cement", qty: 8 }]) },
    matches: [match("form.lines", "slip.lines", [[0]])],
  })
  it("leaves the match and the amount not sure", () => {
    expect(two({ has_match: { table: "slip.lines" } }).verdict).toBe("not_sure")
    expect(two({ ge: [{ col: "qty" }, received] }).verdict).toBe("not_sure")
  })
})
