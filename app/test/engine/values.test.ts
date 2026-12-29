import { describe, expect, it, test } from "vitest"
import { formatValue, numberStyle, parseCell, sharedUnit, unitOf } from "@shared/values"

describe("numbers and money: one clear reading", () => {
  test.each<[string, number]>([
    ["100", 100],
    ["0", 0],
    ["26.25", 26.25],
    ["0.1", 0.1],
    ["-50", -50],
    ["(50)", -50],
    ["(1,250.00)", -1250],
    ["18%", 18],
    ["18 %", 18],
    ["1,250.00", 1250],
    ["1,250", 1250],
    ["1,234,567", 1234567],
    ["1,00,000", 100000],
    ["12,34,567.50", 1234567.5],
    ["1.234,56", 1234.56],
    ["1.250.000", 1250000],
    ["1 250 000", 1250000],
    ["₹1,00,000", 100000],
    ["Rs. 500", 500],
    ["Rs. 1,250.00", 1250],
    ["$ 1,234.56", 1234.56],
    ["EUR 45.50", 45.5],
    ["100 bags", 100],
    ["12.5 kg", 12.5],
    ["-18.5 °C", -18.5],
    ["-18°", -18],
    ["  42  ", 42],
  ])("%j is %d", (source, value) => {
    for (const type of ["number", "money"] as const) {
      expect(parseCell(type, "found", source), type).toMatchObject({ status: "found", value, source })
    }
  })
})

it("reads an area as a number, but not as money", () => {
  expect(parseCell("number", "found", "42 m²").value).toBe(42)
  expect(parseCell("money", "found", "42 m²").status).toBe("ambiguous")
})

describe("numbers: the style of the document settles two readings", () => {
  test.each<[string, "dot" | "comma" | "mixed" | undefined, number | "ambiguous"]>([
    ["26.250", undefined, "ambiguous"],
    ["26.250", "dot", 26.25],
    ["26.250", "comma", 26250],
    ["1,250", undefined, 1250],
    ["1,250", "dot", 1250],
    ["1,250", "comma", 1.25],
    ["1250,50", "comma", 1250.5],
    // Most likely 1,250 or 12,500 with a digit lost
    ["12,50", "dot", "ambiguous"],
    ["12.50", "comma", "ambiguous"],
    ["12,50", undefined, 12.5],
    ["12,50", "mixed", "ambiguous"],
    ["12.50", "mixed", "ambiguous"],
    ["1,250", "mixed", "ambiguous"],
    ["1,250.00", "mixed", 1250],
    ["1,234,567", "mixed", 1234567],
    ["42", "mixed", 42],
    ["$1,2345", undefined, "ambiguous"],
    ["1,2345", "comma", 1.2345],
    ["1.2345", undefined, 1.2345],
  ])("%j with style %s is %s", (source, style, want) => {
    const cell = parseCell("number", "found", source, style)
    expect(cell).toMatchObject(want === "ambiguous" ? { status: "ambiguous", value: null } : { status: "found", value: want })
  })
})

describe("a number with its scale is never read without it", () => {
  test.each(["1.5M", "2 M", "2b", "2 B", "5 doz", "5 dz", "5 doz.", "5 mln", "$2M", "₹2L", "4k"])("%j", (source) => {
    for (const type of ["number", "money"] as const)
      expect(parseCell(type, "found", source), type).toMatchObject({ status: "ambiguous", value: null })
  })
  test.each([["2 m", 2], ["5 L", 5], ["40 mm", 40], ["15MM", 15]] as const)("%j is a size", (source, value) => {
    expect(parseCell("number", "found", source).value).toBe(value)
  })
})

describe("units", () => {
  test.each<[string, string, boolean]>([
    ["USD 100", "₹100", false], ["$100", "€100", false], ["100 kg", "100 g", false], ["100 kg", "₹100", false],
    ["10 bags", "10 boxes", false], ["18%", "18 kg", false], ["US$ 5", "A$5", false], ["-18 °C", "0 °F", false],
    ["Rs. 500", "₹500", true], ["INR 500", "500 rupees", true], ["$5", "USD 5", true], ["$5", "C$5", true],
    ["5 Ltr", "5 litres", true], ["10 bags", "10 Bag", true], ["10 nos", "10 pcs.", true], ["3 days", "3 Day", true],
    ["5 kg", "5 KGS", true], ["30 days from today", "30 days", true], ["5 working days", "5 days", false], ["15MM", "15 mm", true], ["18 %", "18%", true], ["-18°", "-18 °C", true],
    // Only one unit is visible, or a word that is no unit
    ["100", "₹100", true], ["100 kg", "100", true], ["Rs. 500 only", "₹500/-", true], ["Total 500", "Rs 500", true],
  ])("%j and %j may be compared: %s", (a, b, may) => {
    const [x, y] = [unitOf(a), unitOf(b)]
    expect(!x || !y || sharedUnit(x, y) !== null).toBe(may)
  })
})

describe("numberStyle", () => {
  test.each<[string, string[], "dot" | "comma" | "mixed" | null]>([
    ["decimal point after grouping", ["1,250.50"], "dot"],
    ["two decimals after a point", ["100", "26.25"], "dot"],
    ["decimal comma after grouping", ["1.250,50"], "comma"],
    ["two decimals after a comma", ["26,25"], "comma"],
    ["one clear number among unclear ones", ["26.250", "1.250,50"], "comma"],
    ["no numbers", [], null],
    ["whole numbers only", ["100", "7"], null],
    ["only a number that reads both ways", ["26.250"], null],
    ["a date is not evidence", ["29.12.2026"], null],
    ["words are ignored", ["Cement bag", "1,250.50"], "dot"],
    ["both styles beyond doubt", ["1,250.50", "1.250,50"], "mixed"],
    ["both styles, neither beyond doubt", ["26.25", "12,50"], "mixed"],
    ["a number with both signs counts more than one that lost a digit", ["1,250.50", "12,50"], "dot"],
    ["grouping that is broken is no evidence", ["1,2345"], null],
  ])("%s", (_name, sources, want) => {
    expect(numberStyle(sources)).toBe(want)
  })
})

describe("dates", () => {
  test.each<[string, string]>([
    ["2026-12-29", "2026-12-29"],
    ["29/12/2026", "2026-12-29"],
    ["29-12-2026", "2026-12-29"],
    ["29.12.2026", "2026-12-29"],
    ["29 Dec 2026", "2026-12-29"],
    ["29 December 2026", "2026-12-29"],
    ["December 29, 2026", "2026-12-29"],
    ["15/04/2026", "2026-04-15"],
    ["3 April 2026", "2026-04-03"],
    ["29 Feb 2028", "2028-02-29"],
  ])("%j is %s", (source, value) => {
    expect(parseCell("date", "found", source)).toMatchObject({ status: "found", value, source })
  })
})

describe("printed but not usable is ambiguous, never missing", () => {
  test.each<["number" | "money" | "date" | "boolean", string, string]>([
    ["number", "words", "twelve"],
    ["number", "not applicable", "N/A"],
    ["number", "a dash", "-"],
    ["number", "two numbers", "100 bags of 50 kg"],
    ["number", "a fraction or date", "10/12"],
    ["number", "broken grouping", "1.2.3"],
    ["money", "words", "free"],
    ["date", "day and month can be swapped", "03/04/2026"],
    ["date", "swapped with dashes", "03-04-2026"],
    ["date", "swapped with dots", "03.04.2026"],
    ["date", "31 February", "31/02/2026"],
    ["date", "30 February, year first", "2026-02-30"],
    ["date", "month 13", "2026-13-01"],
    ["date", "29 February in an ordinary year", "29 Feb 2026"],
    ["date", "words", "next Monday"],
    ["boolean", "neither yes nor no", "maybe"],
  ])("%s, %s: %j", (type, _name, source) => {
    expect(parseCell(type, "found", source)).toMatchObject({ status: "ambiguous", value: null, source })
  })
})

describe("booleans", () => {
  test.each<[string, boolean]>([
    ["yes", true], ["Yes", true], ["true", true], ["signed", true], ["checked", true], ["Present", true],
    ["no", false], ["NO", false], ["false", false], ["unsigned", false], ["unchecked", false], ["absent", false],
  ])("%j is %s", (source, value) => {
    expect(parseCell("boolean", "found", source)).toMatchObject({ status: "found", value, source })
  })
  it('never reads "not signed" as true', () => {
    expect(parseCell("boolean", "found", "not signed").value).not.toBe(true)
  })
})

describe("text and status", () => {
  it("keeps text and the exact printed source", () => {
    const cell = parseCell("text", "found", "  Cement bag ")
    expect(cell.status).toBe("found")
    expect(String(cell.value).trim()).toBe("Cement bag")
    expect(cell.source).toBe("  Cement bag ")
  })
  it("does not turn text that looks like a number into a number", () => {
    expect(parseCell("text", "found", "00123").value).toBe("00123")
  })
  test.each(["missing", "unreadable", "ambiguous"] as const)("%s stays %s without a value, for every type", (status) => {
    for (const type of ["text", "number", "money", "date", "boolean"] as const) {
      expect(parseCell(type, status, null), type).toMatchObject({ status, value: null })
    }
  })
  test.each([null, "", "   "])("found with nothing printed (%j) is not found", (source) => {
    for (const type of ["number", "date", "boolean"] as const) {
      const cell = parseCell(type, "found", source)
      expect(cell.status, type).not.toBe("found")
      expect(cell.value, type).toBeNull()
    }
  })
})

describe("formatValue", () => {
  it("shows whole numbers without decimals noise", () => expect(formatValue(100, "number")).toBe("100"))
  it("keeps cents", () => expect(formatValue(1250.5, "money").replace(/,/g, "")).toContain("1250.5"))
  it("shows day and year of a date", () => {
    expect(formatValue("2026-12-29", "date")).toContain("29")
    expect(formatValue("2026-12-29", "date")).toContain("2026")
  })
  it("shows yes and no differently", () => expect(formatValue(true, "boolean")).not.toBe(formatValue(false, "boolean")))
  it("shows text as it is", () => expect(formatValue("Cement bag", "text")).toBe("Cement bag"))
})
