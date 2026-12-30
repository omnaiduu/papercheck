/** Printed text to values, values to printed text, and exact decimal numbers. Nothing here throws. */
import type { Cell, CellStatus, FieldType } from "./types"

/** "mixed": the document has clear numbers of both kinds, so a single comma or point proves nothing. */
export type NumberStyle = "dot" | "comma" | "mixed"

// ---------------------------------------------------------------- exact decimals
/** Decimal numbers are kept as whole numbers of 1/10^12, so 0.1 + 0.2 is exactly 0.3. */
const PLACES = 12
export const ONE = 10n ** BigInt(PLACES)

export function toExact(n: number): bigint | null {
  const m = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/.exec(String(n))
  if (!m) return null // NaN and Infinity
  const [, sign, whole, fraction = "", exponent = "0"] = m
  const shift = PLACES - fraction.length + Number(exponent)
  const digits = BigInt(sign + whole + fraction)
  return shift >= 0
    ? digits * 10n ** BigInt(shift)
    : digits / 10n ** BigInt(-shift)
}

/** Rounds to 6 places, so 1 / 3 * 3 is 1 again. */
export function round(exact: bigint): bigint {
  const unit = ONE / 1_000_000n
  const half = exact < 0n ? -unit / 2n : unit / 2n
  return ((exact + half) / unit) * unit
}
export const fromExact = (exact: bigint): number =>
  Number(round(exact) / (ONE / 1_000_000n)) / 1_000_000

// ---------------------------------------------------------------- numbers
const amount = (group: string, decimal: string) =>
  new RegExp(
    // 1250 or 1,250,000 or the Indian 12,34,567
    `^(?:\\d+|[1-9]\\d{0,2}(?:([${group} ])\\d{3})(?:\\1\\d{3})*|[1-9]\\d?(?:([${group} ])\\d{2})(?:\\2\\d{2})*\\2\\d{3})(?:${decimal}\\d+)?$`
  )
const DOT = amount(",", "\\.")
const COMMA = amount(".", ",")
/** "5 lakh" is not 5. Such words are left for a person. */
const SCALE_WORD =
  /(?<!\p{L})(?:k|cr|bn|mn|tn|mio|mrd|tsd|mil|lakhs?|lacs?|crores?|(?:dozen|hundred|thousand|million|billion|trillion)s?)(?!\p{L})/iu
/** Also a scale, but only behind a number: "Block B 5" is 5. A small "m" is a size, and so is "15MM". */
const SCALE_BEHIND = /^\s*(?:M|[bB]|(?:[dD](?:o?z)|mln|MLN))(?!\p{L})/u
/** "$2M" is two million and "₹2L" two lakh, but "2 m" and "2 L" can be sizes. */
const MONEY_SCALE = /^\s*(?:mm?|l)(?!\p{L})/iu

/** Splits printed text into a sign and the digits with their separators. */
function numberParts(
  source: string
): { negative: boolean; digits: string } | null {
  const first = source.search(/\d/)
  if (first < 0) return null
  const last = source.search(/\d\D*$/)
  let before = source.slice(0, first)
  let digits = source.slice(first, last + 1)
  const after = source.slice(last + 1)

  // ".5" is 0.5, but "Rs.5" is 5
  if (/(?:^|[^\p{L}])\.$/u.test(before)) {
    before = before.slice(0, -1)
    digits = `0.${digits}`
  }
  // "R-17" is a reference and "Total - 500" a label, not a minus. "USD -50" is minus 50
  if (/\p{L}\.?(?:[-−–]\s*|\s+[-−–]\s+)$/u.test(before)) return null
  if (/(?<!\p{L})(?:minus|negative|less)(?!\p{L})/iu.test(before)) return null
  if (SCALE_BEHIND.test(after)) return null
  if (SCALE_WORD.test(after) || SCALE_WORD.test(before.replace(/\bk\b/i, "")))
    return null
  // "5O" and "l00" are most likely 50 and 100, read badly
  if (/(?<!\p{L})[oil]+$/iu.test(before) || /^[oil]+(?!\p{L})/iu.test(after))
    return null

  const lead = before.replace(/[\p{Sc}\s]/gu, "")
  const tail = after.replace(/[\p{Sc}\s]/gu, "")
  if (!/^[\p{L}.]*[-−–+(]?[\p{L}.]*$/u.test(lead)) return null
  // "-18 °C" and "42 m²" are a number and its unit
  if (!/^%?(?:°?(?:[\p{L}.]+[²³]?)?|\/-)\)?$/u.test(tail)) return null
  if (lead.includes("(") !== tail.includes(")")) return null
  return {
    negative: /[-−–(]/.test(lead),
    digits: digits.replace(/['’\s]/g, " "),
  }
}

function readings(digits: string): { dot?: number; comma?: number } {
  // More digits than a number can hold exactly: an account number, not a quantity
  if (digits.replace(/\D/g, "").length > 15) return {}
  return {
    dot: DOT.test(digits) ? Number(digits.replace(/[, ]/g, "")) : undefined,
    comma: COMMA.test(digits)
      ? Number(digits.replace(/[. ]/g, "").replace(",", "."))
      : undefined,
  }
}

/** "1,2345" is a comma that slipped far more often than four decimals. Only a paper that writes decimals so settles it. */
const isOdd = (digits: string) => /^\d+,\d{4,}$/.test(digits)
/** "1,250.00" and "1,234,567" can be read in one way whatever the rest of the paper does. "12,50" cannot. */
const isPlain = (digits: string) => (digits.match(/[., ]/g)?.length ?? 0) >= 2

/**
 * "5,000-" as some tills and accounts print an amount taken off. Only straight behind an amount with a
 * separator: "500-", "5,000.-" and "Rs 5,000-" are ways to write a plain price. It may still be one,
 * so the engine lets such a number decide nothing except inside "taken_off".
 */
export const isTrailingMinus = (source: string): boolean =>
  /^\s*[$€£¥]?\s*\d+(?:[.,'’ ]\d+)+[-−]\s*$/.test(source)

function parseNumber(
  source: string,
  type: FieldType,
  style?: NumberStyle
): number | null {
  if (type === "money" && isTrailingMinus(source)) {
    const size = parseNumber(source.replace(/[-−]\s*$/, ""), type, style)
    return size === null || size === 0 ? size : -size
  }
  const parts = numberParts(source)
  if (!parts) return null
  if (type === "money" && MONEY_SCALE.test(source.replace(/^.*\d/s, "")))
    return null
  const { digits, negative } = parts
  const { dot, comma } = readings(digits)
  let value = dot ?? comma
  if (dot !== comma) {
    const only = dot === undefined ? "comma" : comma === undefined && "dot"
    if (style === "mixed" && !(only && isPlain(digits))) return null
    if (isOdd(digits) && style !== "comma") return null
    if (only) {
      // Unlike the rest of the paper: more likely a digit was lost than that the writer changed
      if (style && style !== "mixed" && style !== only) return null
    } else if (style) value = style === "dot" ? dot : comma
    else if (digits.includes(".")) return null // 26.250 can be 26.25 or 26250
  }
  if (value === undefined) return null
  return negative && value !== 0 ? -value : value
}

/** How a document writes its decimals, from the numbers that can be read in one way only. */
export function numberStyle(sources: string[]): NumberStyle | null {
  const seen = new Set<NumberStyle>()
  const sure = new Set<NumberStyle>()
  for (const source of sources) {
    const digits = numberParts(source)?.digits
    if (!digits || isOdd(digits)) continue
    const { dot, comma } = readings(digits)
    if ((dot === undefined) === (comma === undefined)) continue
    const style = dot === undefined ? "comma" : "dot"
    seen.add(style)
    if (isPlain(digits)) sure.add(style)
  }
  if (seen.size < 2) return [...seen][0] ?? null
  return sure.size === 1 ? [...sure][0]! : "mixed"
}

// ---------------------------------------------------------------- units
export interface Unit {
  /** What it can stand for: "$" is the dollar of several countries. */
  codes: string[]
  /** As printed. */
  shown: string
  money: boolean
}
const words = (text: string) => text.split(" ")
const RUPEE = words("INR PKR LKR NPR")
const CURRENCY: Record<string, string[]> = {
  $: words("USD AUD CAD NZD SGD HKD MXN"),
  "€": ["EUR"],
  "£": ["GBP"],
  "₹": ["INR"],
  "¥": words("JPY CNY"),
  us$: ["USD"],
  a$: ["AUD"],
  au$: ["AUD"],
  c$: ["CAD"],
  ca$: ["CAD"],
  nz$: ["NZD"],
  s$: ["SGD"],
  hk$: ["HKD"],
  r$: ["BRL"],
  rs: RUPEE,
  re: RUPEE,
  rupee: RUPEE,
  euro: ["EUR"],
  dollar: words("USD AUD CAD NZD SGD HKD"),
  kr: words("SEK NOK DKK ISK"),
  ...Object.fromEntries(
    words(
      "USD EUR GBP INR PKR LKR NPR BDT AED SAR QAR OMR KWD BHD JPY CNY KRW AUD CAD NZD SGD HKD MXN BRL ZAR NGN KES GHS EGP PLN CZK HUF RON SEK NOK DKK ISK CHF THB VND IDR MYR PHP TWD ILS"
    ).map((code) => [code.toLowerCase(), [code]])
  ),
}
/** Other ways to write a unit. A word that is not here is a unit of its own: bags are not boxes. */
const MEASURE = new Map(
  Object.entries({
    "%": "",
    piece: "pc pcs nos no ea each unit",
    kg: "kgs kilo kilogram",
    g: "gm gms gr gram",
    t: "ton tonne mt",
    lb: "lbs pound",
    l: "lt ltr ltrs litre liter",
    ml: "mls",
    km: "kms",
    m: "mtr mtrs metre meter",
    cm: "cms",
    mm: "mms",
    ft: "feet foot",
    in: "inch inches",
    hour: "h hr hrs",
    minute: "min mins",
    day: "d",
    week: "wk wks",
    month: "mo mth mths",
    year: "yr yrs",
    "°c": "c celsius",
    "°f": "f fahrenheit",
  }).flatMap(([unit, others]) =>
    [unit, ...words(others)].map((name): [string, string] => [name, unit])
  )
)
MEASURE.delete("")
/** Words behind a number that say nothing about its unit. */
const NO_UNIT = new Set(
  words("only net gross total approx st nd rd th") // "5th", "Rs. 500 only"
)
const singular = (word: string) =>
  word.length > 3
    ? word.replace(/(x|ch|sh|ss)es$/, "$1").replace(/(?<!s)s$/, "")
    : word

/** The unit printed beside a number, or null when none can be seen. */
export function unitOf(source: string): Unit | null {
  const first = source.search(/\d/)
  if (first < 0) return null
  const before = source.slice(0, first)
  const after = source.slice(source.search(/\d\D*$/) + 1)
  const money = [before, after].flatMap((side) =>
    (side.match(/\p{L}{0,2}\p{Sc}|\p{L}+/gu) ?? []).flatMap((shown) => {
      const name = singular(shown.toLowerCase())
      const symbol = /\p{Sc}$/u.exec(shown)?.[0]
      const codes = Object.hasOwn(CURRENCY, name)
        ? CURRENCY[name]!
        : symbol && (CURRENCY[symbol] ?? [symbol])
      return codes ? [{ codes, shown, money: true }] : []
    })
  )
  if (money.length) {
    const [one, ...others] = money as [Unit, ...Unit[]]
    return others.reduce(
      (a, b) => ({ ...a, codes: a.codes.filter((c) => b.codes.includes(c)) }),
      one
    )
  }
  const tail = after
    .replace(/[^\p{L}°%²³\s]/gu, "")
    .split(/\s+/)
    .filter((w) => w && !NO_UNIT.has(w.toLowerCase()))
  if (!tail.length) return null
  // "30 days from today" is in days, but "5 working days" are not 5 days
  const known = measureOf(tail[0]!)
  const shown = known ? tail[0]! : tail.join(" ")
  return {
    codes: known ?? [singular(shown.toLowerCase())],
    shown,
    money: false,
  }
}
function measureOf(printed: string): string[] | null {
  const word = printed.toLowerCase()
  if (word === "°") return ["°c", "°f"]
  const found = [word, singular(word)].find((w) => MEASURE.has(w))
  return found ? [MEASURE.get(found)!] : null
}
/** What two units have in common, or null when they are surely different. Kilograms are not turned into grams. */
export function sharedUnit(a: Unit, b: Unit): Unit | null {
  const codes = a.codes.filter((c) => b.codes.includes(c))
  return codes.length ? { ...a, codes } : null
}

// ---------------------------------------------------------------- dates
const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
]
const DAY_MS = 86_400_000

/** Days since 1970, or null when this is not a real YYYY-MM-DD date. */
export function dayNumber(iso: string): number | null {
  const ms = /^\d{4}-\d{2}-\d{2}$/.test(iso)
    ? Date.parse(`${iso}T00:00:00Z`)
    : NaN
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== iso)
    return null
  return ms / DAY_MS
}
export const dayToIso = (day: number): string =>
  new Date(day * DAY_MS).toISOString().slice(0, 10)

function isoDate(year: string, month: number, day: string): string | null {
  const iso = `${year}-${String(month).padStart(2, "0")}-${day.padStart(2, "0")}`
  return dayNumber(iso) === null ? null : iso
}
/** 1 to 12, or 0. Accepts "Dec", "Sept" and "December". */
const monthNumber = (word: string): number =>
  word.length < 3
    ? 0
    : MONTHS.findIndex((m) => m.startsWith(word.toLowerCase())) + 1

function parseDate(source: string): string | null {
  const s = source.trim()
  let m = /^(\d{4})([-/.])(\d{1,2})\2(\d{1,2})$/.exec(s)
  if (m) return isoDate(m[1]!, Number(m[3]), m[4]!)

  m = /^(\d{1,2})([-/.])(\d{1,2})\2(\d{4})$/.exec(s)
  if (m) {
    const [, a, , b, year] = m as unknown as string[]
    if (Number(b) > 12) return isoDate(year!, Number(a), b!)
    // 03/04/2026 is 3 April or March 4
    if (Number(a) <= 12 && Number(a) !== Number(b)) return null
    return isoDate(year!, Number(b), a!)
  }
  m = /^(\d{1,2})(?:st|nd|rd|th)?[\s-]+([a-z]+)\.?,?[\s-]+(\d{4})$/i.exec(s)
  if (m) return isoDate(m[3]!, monthNumber(m[2]!), m[1]!)
  m = /^([a-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/i.exec(s)
  if (m) return isoDate(m[3]!, monthNumber(m[1]!), m[2]!)
  return null
}

// ---------------------------------------------------------------- yes and no
const YES = ["yes", "y", "true", "signed", "checked", "ticked", "present"]
const NO = [
  "no",
  "n",
  "false",
  "absent",
  "unsigned",
  "unchecked",
  "unticked",
  "not signed",
  "not checked",
  "not ticked",
  "not present",
]
function parseBoolean(source: string): boolean | null {
  const word = sameText(source).replace(/\.$/, "")
  if (YES.includes(word)) return true
  return NO.includes(word) ? false : null
}

// ---------------------------------------------------------------- cells
/** The form in which two texts are compared: no case, no repeated spaces, one way to write "é". */
export const sameText = (text: string): string =>
  text.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase()

export function parseCell(
  type: FieldType,
  status: CellStatus,
  source: string | null,
  style?: NumberStyle | null
): Cell {
  if (status !== "found") return { status, value: null, source }
  const value = parseValue(type, source ?? "", style ?? undefined)
  return value === null
    ? { status: "ambiguous", value, source }
    : { status, value, source }
}

function parseValue(
  type: FieldType,
  source: string,
  style?: NumberStyle
): Cell["value"] {
  switch (type) {
    case "number":
    case "money":
      return parseNumber(source, type, style)
    case "date":
      return parseDate(source)
    case "boolean":
      return parseBoolean(source)
    default:
      void (type satisfies "text")
      // An empty line such as "____", a dash or "N/A" is not proof that something was filled in
      return /^[\s\-−–—_.…/]*$/.test(source) ||
        /^\s*(n\s*[./]?\s*a\.?|not applicable)\s*$/i.test(source)
        ? null
        : source.trim()
  }
}

export function formatValue(value: Cell["value"], type: FieldType): string {
  if (value === null || value === undefined) return "no value"
  if (typeof value === "boolean") return value ? "yes" : "no"
  if (typeof value === "number") {
    const cents = type === "money" && !Number.isInteger(value) ? 2 : 0
    return value.toLocaleString("en-US", {
      minimumFractionDigits: cents,
      maximumFractionDigits: 6,
    })
  }
  if (type === "date" && dayNumber(value) !== null) {
    const [year, month, day] = value.split("-")
    const name = MONTHS[Number(month) - 1]!.slice(0, 3)
    return `${Number(day)} ${name[0]!.toUpperCase()}${name.slice(1)} ${year}`
  }
  return value
}
