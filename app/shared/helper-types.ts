/** Shapes of the rule helper: example papers, and the amounts read besides those of the rule. */
import type { EvaluationInput, ScalarField, Verdict } from "./types"

export type AmountKind = "subtotal" | "tax" | "service" | "discount" | "total" | "other"
/** A printed amount that is read although the rule does not use it (yet). `field` is a normal money field of the workflow. */
export interface ExtraAmount { field: ScalarField; label: string; kind: AmountKind }
/** One example paper: a stored test paper with its newest finished reading. */
export interface Example extends EvaluationInput {
  testId: string
  name: string
  /** What the person says is right. */
  expected: Verdict
  /** The amounts that were read besides those of the rule, for this example's paper kind. */
  extras: ExtraAmount[]
}
