/** Which calendar day it is somewhere. A rule that says "today" means the day of the person who sends the papers. */
import type { WorkflowDefinition } from "./types"

/** Whether the answer of this rule can change from one day to the next. */
export const usesToday = ({ formula }: Pick<WorkflowDefinition, "formula">) =>
  JSON.stringify(formula).includes('"today":true')

/** For a time zone that nobody chose. */
export const DEFAULT_ZONE = "UTC"

/** True for a name such as "Asia/Kolkata". Fixed differences such as "+05:30" are not names: they know no summer time. */
export function isZone(name: unknown): name is string {
  if (typeof name !== "string" || !/^[a-z][\w+/-]{1,63}$/i.test(name))
    return false
  try {
    new Intl.DateTimeFormat("en", { timeZone: name })
    return true
  } catch {
    return false
  }
}

/** YYYY-MM-DD at this moment in this time zone, with summer time. */
export function dayIn(zone: string, at: Date | string): string {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: zone,
    calendar: "gregory",
    numberingSystem: "latn",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(at))
  const part = (type: string) => parts.find((p) => p.type === type)!.value
  return `${part("year")}-${part("month")}-${part("day")}`
}
