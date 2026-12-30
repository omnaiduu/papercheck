/** The sample receipts, read already, as the papers of a first conversation. */
import { nanoid } from "nanoid"
import receipt1 from "../public/samples/receipt-1.png?inline"
import receipt2 from "../public/samples/receipt-2.png?inline"
import receipt3 from "../public/samples/receipt-3.png?inline"
import samples from "../seed/samples.json"
import { dayIn } from "../shared/day"
import { evaluate } from "../shared/engine"
import type { WorkflowDefinition } from "../shared/types"
import { readKey } from "./judge"
import { reserveForGuest, type Counted } from "./limits"
import { insertRows, orm } from "./orm"
import { storeAsPage, storePapers } from "./papers"
import { mergePages, neededFrom } from "./reader"
import { run_files, run_steps, runs, test_cases } from "./schema"
import { ownZone } from "./settings"
import { createWorkflow } from "./writes"

// ---------------------------------------------------------------- the sample receipts
const PICTURES: Record<string, string> = {
  "receipt-1.png": receipt1,
  "receipt-2.png": receipt2,
  "receipt-3.png": receipt3,
}

/**
 * A new draft with three example receipts and their saved readings, so that only the chat asks the model anything.
 * The copies belong to the person, and go away like everything else they made.
 */
export async function trySamples(
  env: Env,
  by: Counted | null,
  zone: string | null
): Promise<{ workflowId: string }> {
  if (by) await reserveForGuest(env, "saves", 1, by)
  const guest = by?.guest ?? null
  const { definition, tests } = samples.receipts
  const def = definition as unknown as WorkflowDefinition
  const workflowId = await createWorkflow(
    env,
    { definition: def, public: false },
    guest
  )
  const document = def.documents[0]!.key
  const examples = tests.map((test) => ({
    ...test,
    id: nanoid(),
    runId: nanoid(),
  }))
  const images = examples.map((e) => ({
    mime: "image/png",
    bytes: Buffer.from(PICTURES[e.file]!.split(",")[1]!, "base64"),
  }))
  const stored = await storePapers(
    env,
    examples.map((e, i) => ({
      name: e.file,
      document,
      mime: images[i]!.mime,
      file: new Blob([images[i]!.bytes]),
    }))
  )
  for (const [i, { id }] of stored.entries())
    await storeAsPage(env, id, images[i]!)

  const timeZone = zone ?? (await ownZone(env))
  const start = Date.now()
  const at = (i: number) => new Date(start + i).toISOString()
  const printed = samples.files as unknown as Record<
    string,
    { readings: Record<string, { status: string; source: string | null }> }
  >
  const done = examples.map((e, i) => {
    const fields = Object.fromEntries(
      Object.entries(printed[e.file]!.readings).map(([name, c]) => [
        name,
        { status: c.status as "found" | "missing", value: c.source },
      ])
    )
    const readings = mergePages(def, [
      { document, page: 1, answer: { fields, tables: {} } },
    ])
    const today = dayIn(timeZone, at(i))
    const evaluation = evaluate(def, {
      readings,
      matches: [],
      answers: [],
      today,
    })
    // So that a conversation does not read them again
    const seen: Record<string, unknown> = { counted: true }
    for (const f of neededFrom(def, document))
      seen[readKey(stored[i]!.id, 1, f)] = fields[f.name]
    return { readings, evaluation, today, seen }
  })
  const db = orm(env)
  await db.batch([
    insertRows(
      env,
      test_cases,
      examples.map((e, i) => ({
        id: e.id,
        workflow_id: workflowId,
        name: e.name,
        // No marks: the person says in the chat what is right
        expected: "not_sure" as const,
        unmarked: true,
        files: [stored[i]!],
        seen: done[i]!.seen,
        created_at: at(i),
      }))
    ),
    insertRows(
      env,
      runs,
      examples.map((e, i) => ({
        id: e.runId,
        workflow_id: workflowId,
        version: 1,
        mode: "test" as const,
        source: "website" as const,
        status: "done" as const,
        verdict: done[i]!.evaluation.verdict,
        reason: done[i]!.evaluation.reason,
        expected: null,
        test_case_id: e.id,
        result: {
          readings: done[i]!.readings,
          matches: [],
          answers: [],
          evaluation: done[i]!.evaluation,
        },
        guest,
        created_at: at(i),
        finished_at: at(i),
        duration_ms: 0,
        today: done[i]!.today,
        time_zone: timeZone,
      }))
    ),
    insertRows(
      env,
      run_files,
      examples.map((e, i) => ({
        run_id: e.runId,
        file_id: stored[i]!.id,
        position: 0,
        document,
      }))
    ),
    insertRows(
      env,
      run_steps,
      examples.map((e) => ({
        run_id: e.runId,
        seq: 3,
        kind: "read" as const,
        title: "Read the papers",
        status: "done" as const,
        detail: "The saved reading of a sample. The AI was not asked.",
      }))
    ),
  ])
  return { workflowId }
}
