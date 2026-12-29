import type { Verdict, Workflow, WorkflowSummary } from "@shared/types"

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

/** The easiest first: one page and one clear answer. Three papers at once come last. */
const EASIEST = [
  "Rental agreements",
  "Leave requests",
  "Expense claims",
  "Delivery checks",
]
export const easiestFirst = (list: WorkflowSummary[]) => {
  const place = ({ madeBy, name }: WorkflowSummary) =>
    madeBy === "owner" && EASIEST.includes(name)
      ? EASIEST.indexOf(name)
      : EASIEST.length
  return [...list].sort((a, b) => place(a) - place(b))
}

/** The sample behind the first button on the home page, or null when its workflow is not there. */
export function firstSample(workflows: WorkflowSummary[]) {
  const workflow = workflows.find(
    (w) => w.madeBy === "owner" && w.name === EASIEST[0] && w.status === "live"
  )
  const sample = samples[EASIEST[0]!]!.find((s) => s.expected === "problem")!
  return workflow ? { workflow, sample } : null
}

/** For a rule that has no samples of its own, when there is no paper at hand. */
export const loosePapers = [
  { label: "Rental agreement", file: "rental-high-deposit.png" },
  { label: "Leave form", file: "leave-signed.png" },
  { label: "Expense claim", file: "expense-ok.png" },
  { label: "Bill", file: "delivery-bill.png" },
]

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
export async function loadPaper(name: string) {
  const response = await fetch(
    new URL(`/samples/${name}`, window.location.origin)
  )
  if (!response.ok)
    throw new Error("The sample paper could not be loaded. Try again.")
  return new File([await response.blob()], name, { type: "image/png" })
}
export const loadSample = (sample: Sample) =>
  Promise.all(
    sample.files.map(async ({ name, document }) => ({
      file: await loadPaper(name),
      document,
    }))
  )
