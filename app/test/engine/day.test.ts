import { describe, expect, it } from "vitest"
import { dayIn, isZone } from "@shared/day"

describe("the day somewhere", () => {
  it.each([
    ["Asia/Kolkata", "2026-12-28T18:29:59Z", "2026-12-28"],
    ["Asia/Kolkata", "2026-12-28T18:30:00Z", "2026-12-29"],
    ["America/New_York", "2026-12-29T04:59:00Z", "2026-12-28"],
    ["Pacific/Kiritimati", "2026-12-31T10:00:00Z", "2027-01-01"],
    ["UTC", "2026-12-28T23:59:59Z", "2026-12-28"],
    // Berlin is two hours ahead in summer and one in winter. The clocks change on 29 March and 25 October 2026.
    ["Europe/Berlin", "2026-03-28T22:30:00Z", "2026-03-28"],
    ["Europe/Berlin", "2026-03-29T22:30:00Z", "2026-03-30"],
    ["Europe/Berlin", "2026-10-24T22:30:00Z", "2026-10-25"],
    ["Europe/Berlin", "2026-10-25T22:30:00Z", "2026-10-25"],
  ])("in %s at %s is %s", (zone, at, day) => {
    expect(dayIn(zone, at)).toBe(day)
    expect(dayIn(zone, new Date(at))).toBe(day)
  })
})

describe("a time zone", () => {
  it.each([
    "UTC",
    "Asia/Kolkata",
    "Asia/Calcutta",
    "America/Argentina/Buenos_Aires",
    "Etc/GMT+5",
  ])("may be %s", (zone) => expect(isZone(zone)).toBe(true))
  it.each([
    "",
    "Mars/Olympus",
    "+05:30",
    "Etc/Unknown",
    "Asia/Kolkata; DROP",
    " UTC",
    "A".repeat(500),
    null,
    undefined,
    5,
  ])("may not be %j", (zone) => expect(isZone(zone)).toBe(false))
})
