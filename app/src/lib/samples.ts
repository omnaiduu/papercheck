import type { Verdict, Workflow } from "@shared/types"

export interface Sample {
  name: string
  expected: Verdict
  /** File in /samples, and the paper it is. */
  files: { name: string; document: string }[]
}
const one = (
  name: string,
  expected: Verdict,
  file: string,
  document: string
): Sample => ({ name, expected, files: [{ name: file, document }] })

/** The invented papers that belong to the four demo workflows. The full list with answers is seed/samples.json. */
const samples: Record<string, Sample[]> = {
  "Leave requests": [
    one("Signed, enough balance", "pass", "leave-signed.png", "form"),
    one(
      "Two days asked, one left",
      "problem",
      "leave-over-balance.png",
      "form"
    ),
  ],
  "Expense claims": [
    one("Adds up, exactly 8,000", "pass", "expense-ok.png", "claim"),
    one("One amount blotted out", "not_sure", "expense-blot.png", "claim"),
  ],
  "Rental agreements": [
    one("Deposit is one month", "pass", "rental-ok.png", "agreement"),
    one(
      "Deposit above two months",
      "problem",
      "rental-high-deposit.png",
      "agreement"
    ),
  ],
  "Delivery checks": [
    {
      name: "One price raised",
      expected: "problem",
      files: [
        { name: "delivery-order.png", document: "order" },
        { name: "delivery-note.png", document: "note" },
        { name: "delivery-bill.png", document: "bill" },
      ],
    },
  ],
}

/** For lists, where the kinds of paper are not known. */
export const hasSamples = (workflowName: string) => workflowName in samples

export function samplesFor({
  definition: { name, documents },
}: Pick<Workflow, "definition">) {
  const known = new Set(documents.map((d) => d.key))
  return (samples[name] ?? []).filter((s) =>
    s.files.every((f) => known.has(f.document))
  )
}

/** Who did not make a workflow can only use it while it is live. */
export const canUse = (w: Pick<Workflow, "canEdit" | "status">) =>
  w.canEdit || w.status === "live"
export const canTry = (workflow: Workflow) =>
  canUse(workflow) && samplesFor(workflow).length > 0

/** The same bytes the server knows, so the practice answers match. */
export async function loadSample(sample: Sample) {
  return Promise.all(
    sample.files.map(async ({ name, document }) => {
      const response = await fetch(
        new URL(`/samples/${name}`, window.location.origin)
      )
      if (!response.ok)
        throw new Error("The sample paper could not be loaded. Try again.")
      return {
        file: new File([await response.blob()], name, { type: "image/png" }),
        document,
      }
    })
  )
}
