/** The three sample receipts for the made-up server, read as the real one reads them. */
import type { Example, ExtraAmount } from "@shared/helper-types"
import type { Cell, Verdict, WorkflowDefinition } from "@shared/types"
import seed from "../../seed/samples.json"

export const receiptRule = seed.receipts
  .definition as unknown as WorkflowDefinition
export const receiptTests = seed.receipts.tests as {
  name: string
  file: string
  expected: Verdict
}[]

type Printed = { status: string; source: string | null }
const printed = seed.files as unknown as Record<
  string,
  { readings: Record<string, Printed> }
>
const amounts = seed.receipts.amounts as Record<
  string,
  { label: string; kind: ExtraAmount["kind"] }[]
>

export const extrasOf = (file: string): ExtraAmount[] =>
  (amounts[file] ?? []).map(({ label, kind }) => ({
    field: {
      name: `receipt.also_${label
        .toLowerCase()
        .match(/[a-z0-9]+/g)!
        .join("_")}`,
      type: "money",
      description: `the amount printed beside the words "${label}"`,
    },
    label,
    kind,
  }))

const cell = (read?: Printed): Cell =>
  !read
    ? { status: "unreadable", value: null, source: null }
    : {
        status: read.status as Cell["status"],
        value:
          read.source === null ? null : Number(read.source.replace(/,/g, "")),
        source: read.source,
      }

/** `names`: the fields that were asked for. A paper that is not a sample shows nothing that can be read. */
export const receiptReadings = (
  file: string,
  names: string[]
): Example["readings"] => ({
  cells: Object.fromEntries(
    names.map((name) => [name, cell(printed[file]?.readings[name])])
  ),
  tables: {},
  missingDocuments: [],
})
