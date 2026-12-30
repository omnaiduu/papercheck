/** The three sample receipts for the made-up server, read as the real one reads them. */
import type {
  EvaluationInput,
  Verdict,
  WorkflowDefinition,
} from "@shared/types"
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

/** `names`: the fields that were asked for. A paper that is not a sample shows nothing that can be read. */
export const receiptReadings = (
  file: string,
  names: string[]
): EvaluationInput["readings"] => ({
  cells: Object.fromEntries(
    names.map((name) => {
      const read = printed[file]?.readings[name]
      return [
        name,
        !read
          ? { status: "unreadable" as const, value: null, source: null }
          : {
              status: read.status as "found" | "missing",
              value:
                read.source === null
                  ? null
                  : Number(read.source.replace(/,/g, "")),
              source: read.source,
            },
      ]
    })
  ),
  tables: {},
  missingDocuments: [],
})
