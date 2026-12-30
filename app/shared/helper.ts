/**
 * Code only, no network, so the browser and the Worker run the same thing. It decides nothing by
 * itself: every answer comes from the engine.
 */
import { evaluate } from "./engine"
import type { Example } from "./helper-types"
import type { Cell, Verdict, WorkflowDefinition } from "./types"

export interface Tried {
  testId: string
  verdict: Verdict
  expected: Verdict
  agrees: boolean
}

const verdictOf = (def: WorkflowDefinition, example: Example): Verdict =>
  evaluate(def, example).verdict

export const tryRule = (
  def: WorkflowDefinition,
  examples: Example[]
): Tried[] =>
  examples.map((example) => {
    const verdict = verdictOf(def, example)
    const { testId, expected } = example
    return { testId, verdict, expected, agrees: verdict === expected }
  })

export const loosened = (
  before: WorkflowDefinition,
  after: WorkflowDefinition,
  examples: Example[]
): string[] =>
  examples
    .filter(
      (x) =>
        x.expected === "problem" &&
        verdictOf(after, x) === "pass" &&
        verdictOf(before, x) !== "pass"
    )
    .map((x) => x.testId)

// ---------------------------------------------------------------- borrowed numbers
const numberIn = (cell?: Cell) =>
  cell?.status === "found" && typeof cell.value === "number" ? cell.value : null
/** Numbers that anybody may write in a rule. */
const SMALL = new Set([0, 1, 2, 100])
const SCALES: Record<string, number> = {
  k: 1e3,
  thousand: 1e3,
  lakh: 1e5,
  m: 1e6,
  mn: 1e6,
  million: 1e6,
  crore: 1e7,
}

/** Every value that the typed words can stand for: "55.000", "55,000" and "55k" are all 55000. */
function typedNumbers(typed: string[]): Set<number> {
  const found = new Set<number>()
  const number =
    /(\d+(?:[.,' ]\d{3})*(?:[.,]\d+)?|\d+)(?:\s?(k|thousand|lakh|mn|million|crore|m)(?![a-z]))?/gi
  for (const [, digits = "", scale] of typed.join("\n").matchAll(number)) {
    const factor = scale ? SCALES[scale.toLowerCase()]! : 1
    // A point or a comma may group thousands or start the decimals, so both are taken
    for (const text of [
      digits.replace(/[,' ]/g, ""),
      digits.replace(/[.' ]/g, "").replace(",", "."),
      digits.replace(/[.,' ]/g, ""),
    ])
      if (Number.isFinite(Number(text))) found.add(Number(text) * factor)
  }
  return found
}

/** The fixed numbers of a formula, the allowed differences too. */
export function ruleNumbers(node: unknown): number[] {
  if (typeof node !== "object" || node === null) return []
  return Object.entries(node).flatMap(([key, v]) => {
    if (typeof v === "number")
      return ["const", "abs", "pct"].includes(key) ? [v] : []
    return ruleNumbers(v)
  })
}

export function borrowedNumbers(
  def: WorkflowDefinition,
  examples: Example[],
  typed: string[]
): number[] {
  const read = new Set(
    examples.flatMap((x) =>
      [
        ...Object.values(x.readings.cells),
        ...Object.values(x.readings.tables).flatMap((t) =>
          t.rows.flatMap((r) => Object.values(r))
        ),
      ].flatMap((cell) => {
        const n = numberIn(cell)
        return n === null ? [] : [Math.abs(n)]
      })
    )
  )
  const said = typedNumbers(typed)
  return [...new Set(ruleNumbers(def.formula))].filter(
    (n) =>
      read.has(Math.abs(n)) && !SMALL.has(Math.abs(n)) && !said.has(Math.abs(n))
  )
}
