import { describe, expect, it, test } from "vitest"
import type { Cell, Verdict } from "@shared/types"
import { ambiguous, answer, check, expectNumber, match, missing, table, unreadable, type Papers } from "./helpers"
import { bill, expense, freezer, leave, rental } from "./workflows"

type Row = Record<string, string | number | boolean | Cell>

describe("leave form", () => {
  const ok: Row = { "form.start_date": "2026-07-01", "form.end_date": "2026-07-05", "form.days_requested": 5, "form.signed": true }
  test.each<[string, Row, Verdict]>([
    ["everything right", {}, "pass"],
    ["exactly 7 days ahead", { "form.start_date": "2026-06-22", "form.end_date": "2026-06-26" }, "pass"],
    ["6 days ahead", { "form.start_date": "2026-06-21", "form.end_date": "2026-06-25" }, "problem"],
    ["wrong number of days", { "form.days_requested": 4 }, "problem"],
    ["too long", { "form.end_date": "2026-07-11", "form.days_requested": 11 }, "problem"],
    ["not signed", { "form.signed": false }, "problem"],
    ["signature hidden", { "form.signed": unreadable }, "not_sure"],
    ["start date reads two ways", { "form.start_date": ambiguous }, "not_sure"],
    ["date reads two ways but not signed", { "form.start_date": ambiguous, "form.signed": false }, "problem"],
  ])("%s", (_name, change, want) => expect(check(leave, { cells: { ...ok, ...change }, today: "2026-06-15" }).verdict).toBe(want))
})

describe("expense claim", () => {
  const taxi = { what: "Taxi", category: "travel", amount: 40.1, receipt: missing }
  const hotel = { what: "Grand Hotel", category: "Hotel", amount: 600.2, receipt: "R-17" }
  test.each<[string, Row[], number | Cell, boolean, Verdict]>([
    ["everything right", [taxi, hotel], 640.3, true, "pass"],
    ["total is wrong", [taxi, hotel], 650, true, "problem"],
    ["category not allowed", [taxi, { ...hotel, category: "Gifts" }], 640.3, true, "problem"],
    ["large amount without receipt", [taxi, { ...hotel, receipt: missing }], 640.3, true, "problem"],
    ["large amount, receipt number smudged", [taxi, { ...hotel, receipt: unreadable }], 640.3, true, "not_sure"],
    ["total smudged", [taxi, hotel], unreadable, true, "not_sure"],
    ["last page may be missing", [taxi, hotel], 640.3, false, "not_sure"],
    ["last page may be missing, total differs", [taxi, hotel], 900, false, "not_sure"],
    ["no lines read", [], 0, true, "not_sure"],
  ])("%s", (_name, rows, total, complete, want) => {
    expect(check(expense, { cells: { "claim.total": total }, tables: { "claim.items": table(rows, complete) } }).verdict).toBe(want)
  })
  it("the reason names the line without a receipt", () => {
    const got = check(expense, { cells: { "claim.total": 640.3 }, tables: { "claim.items": table([taxi, { ...hotel, receipt: missing }]) } })
    expect(got.reason).toContain("Grand Hotel")
  })
})

describe("rental agreement", () => {
  const ok: Row = { "lease.rent": 1000, "lease.deposit": 2000, "lease.landlord_signature": "A. Rao" }
  test.each<[string, Row, "yes" | "no" | "not_sure" | null, Verdict]>([
    ["everything right", {}, "yes", "pass"],
    ["deposit too high", { "lease.deposit": 2000.01 }, "yes", "problem"],
    ["no signature", { "lease.landlord_signature": missing }, "yes", "problem"],
    ["pets not allowed", {}, "no", "problem"],
    ["pets unclear", {}, "not_sure", "not_sure"],
    ["question not answered", {}, null, "not_sure"],
    ["pets unclear but deposit too high", { "lease.deposit": 5000 }, "not_sure", "problem"],
  ])("%s", (_name, change, pets, want) => {
    expect(check(rental, { cells: { ...ok, ...change }, answers: pets ? [answer("pets", pets)] : [] }).verdict).toBe(want)
  })
  it("marks only the AI answer as an opinion", () => {
    const got = check(rental, { cells: { ...ok, "lease.deposit": 5000 }, answers: [answer("pets", "no")] })
    const problems = got.findings.filter((x) => x.verdict === "problem")
    expect(problems.some((x) => x.opinion)).toBe(true)
    expect(problems.some((x) => !x.opinion)).toBe(true)
  })
})

describe("order, delivery and bill", () => {
  const papers = (o: { delivered: (number | Cell)[]; billed?: number; price?: number; complete?: boolean; found?: Parameters<typeof match>[2] }): Papers => ({
    tables: {
      "order.lines": table([{ item: "Cement 50kg", qty: 100, unit_price: 350 }]),
      "delivery.lines": table(o.delivered.map((qty, i) => ({ item: `Cement (lot ${i + 1})`, qty })), o.complete ?? true),
      "bill.lines": table([{ item: "Cement bag", qty: o.billed ?? 100, unit_price: o.price ?? 350 }]),
    },
    matches: [match("bill.lines", "order.lines", [[0]]), match("bill.lines", "delivery.lines", o.found ?? [o.delivered.map((_, i) => i)])],
  })
  test.each<[string, Parameters<typeof papers>[0], Verdict]>([
    ["all delivered", { delivered: [100] }, "pass"],
    ["delivered in two parts, 60 + 40", { delivered: [60, 40] }, "pass"],
    ["delivered 90, billed 90", { delivered: [90], billed: 90 }, "pass"],
    ["delivered 90, billed 100", { delivered: [90] }, "problem"],
    ["price raised", { delivered: [100], price: 360 }, "problem"],
    ["delivered quantity hidden", { delivered: [unreadable] }, "not_sure"],
    ["quantity hidden but price raised", { delivered: [unreadable], price: 360 }, "problem"],
    ["match not certain", { delivered: [100], found: [{ unsure: [0] }] }, "not_sure"],
    ["billed item is not on the complete delivery note", { delivered: [100], found: [[]] }, "problem"],
    ["billed item is not on a delivery note that may be cut off", { delivered: [100], found: [[]], complete: false }, "not_sure"],
  ])("%s", (_name, o, want) => expect(check(bill, papers(o)).verdict).toBe(want))

  it("ordered 100, delivered 90, billed 100: the reason names the item and both numbers", () => {
    const { reason } = check(bill, papers({ delivered: [90] }))
    expect(reason).toContain("Cement bag")
    expectNumber(reason, 100)
    expectNumber(reason, 90)
  })
  it("no delivery note sent: not sure, and the paper is named", () => {
    const p = papers({ delivered: [], found: [[]], complete: false })
    const got = check(bill, { ...p, notSent: ["delivery"] })
    expect(got.verdict).toBe("not_sure")
    expect(got.findings.map((x) => x.text.toLowerCase()).join(" ")).toContain("delivery note")
  })
})

describe("freezer log", () => {
  test.each<[string, (number | Cell)[], boolean, Verdict]>([
    ["cold all day", [-20, -19, -18], true, "pass"],
    ["one slightly warm reading", [-20, -17.5, -19], true, "pass"],
    ["two slightly warm readings", [-20, -17.5, -17], true, "problem"],
    ["one very warm reading", [-20, -9, -19], true, "problem"],
    ["too few readings", [-20, -19], true, "problem"],
    ["one reading smudged", [-20, unreadable, -19], true, "not_sure"],
    ["page may be cut off", [-20, -19, -18], false, "not_sure"],
    ["page may be cut off, but one reading is very warm", [-20, -9, -19], false, "problem"],
  ])("%s", (_name, temps, complete, want) => {
    const rows = temps.map((temp, i) => ({ time: `${8 + i}:00`, temp }))
    expect(check(freezer, { tables: { "log.readings": table(rows, complete) } }).verdict).toBe(want)
  })
})
