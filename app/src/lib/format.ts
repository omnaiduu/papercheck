import type { Cell, FieldType } from "@shared/types"

export function duration(ms: number | null) {
  if (ms === null) return "–"
  if (ms < 1000) return `${Math.round(ms)} ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`
  return `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`
}

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" })
export function ago(iso: string, now = Date.now()) {
  const seconds = (new Date(iso).getTime() - now) / 1000
  if (seconds > -45) return "just now"
  if (seconds > -3600)
    return relative.format(Math.round(seconds / 60), "minute")
  if (seconds > -86_400)
    return relative.format(Math.round(seconds / 3600), "hour")
  if (seconds > -7 * 86_400)
    return relative.format(Math.round(seconds / 86_400), "day")
  return shortDate(iso)
}
export const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" })
export const fullDate = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
  })

/** A calendar day ("2026-12-29") has no time zone, so it is shown as UTC. */
export const day = (iso: string, withYear = false) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  })

export function cellText(value: Cell["value"], type: FieldType) {
  if (value === null) return "–"
  if (typeof value === "boolean") return value ? "Yes" : "No"
  if (typeof value === "number")
    return value.toLocaleString("en", {
      minimumFractionDigits:
        type === "money" && !Number.isInteger(value) ? 2 : 0,
      maximumFractionDigits: 6,
    })
  if (type === "date" && /^\d{4}-\d\d-\d\d$/.test(value))
    return day(value, true)
  return value
}

export const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString("en")} ${n === 1 ? one : many}`

export const typeLabel: Record<FieldType, string> = {
  text: "Text",
  number: "Number",
  money: "Money",
  date: "Date",
  boolean: "Yes or no",
}
