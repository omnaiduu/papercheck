import { fieldsUsed } from "../../shared/derive"
import type { FailureKind, RunDetail } from "../../shared/types"

/** Finds out by code what kind of thing went wrong. The model only puts it into words. */
export function failureKind(run: RunDetail): FailureKind {
  const { readings, evaluation, verdict } = run
  if (run.status === "failed" || !readings || !evaluation) return "system"
  const right = run.review?.verdict ?? run.expected
  const wrong = right !== null && right !== verdict
  if (verdict === "pass" && !wrong) return "none"
  if (verdict !== "pass" && readings.missingDocuments.length)
    return "missing_document"

  const cells = [
    ...Object.values(readings.cells),
    ...Object.values(readings.tables).flatMap((t) =>
      t.rows.flatMap((row) => Object.values(row))
    ),
  ]
  if (
    wrong &&
    cells.some((c) => c.correctedBy && c.original?.status === "found")
  )
    return "reading"
  if (verdict === "not_sure") {
    const unread =
      cells.some((c) => (c.original ?? c).status !== "found") ||
      fieldsUsed(run.definition).some(
        (f) => f.type === "table" && !readings.tables[f.name]?.complete
      )
    if (unread) return "unreadable"
    if (run.matches.some((m) => m.pairs.some((p) => !p.sure))) return "matching"
  }
  if (evaluation.findings.some((f) => f.opinion && f.verdict === verdict))
    return "judgement"
  if (verdict === "not_sure" && run.matches.length) return "matching"
  return verdict === "problem" && !wrong ? "none" : "rule"
}
