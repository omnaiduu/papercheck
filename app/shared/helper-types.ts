/** A paper as it was read, with what the person says is right. */
import type { EvaluationInput, Verdict } from "./types"

export interface Example extends EvaluationInput {
  testId: string
  name: string
  /** What the person says is right. */
  expected: Verdict
}
