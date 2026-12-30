/**
 * The rule helper: names the printed amounts on example papers, gives the examples with their readings, and makes the
 * sample receipts that are read already. A label is text from somebody's paper: code cleans it, and it goes into no
 * prompt but as the description of a field to read.
 */
import { and, eq, inArray, sql } from "drizzle-orm"
import { nanoid } from "nanoid"
import { z } from "zod"
import receipt1 from "../public/samples/receipt-1.png?inline"
import receipt2 from "../public/samples/receipt-2.png?inline"
import receipt3 from "../public/samples/receipt-3.png?inline"
import samples from "../seed/samples.json"
import { dayIn } from "../shared/day"
import { documentOf, fieldsUsed } from "../shared/derive"
import { evaluate } from "../shared/engine"
import { amounts } from "../shared/helper"
import type { AmountKind, Example, ExtraAmount } from "../shared/helper-types"
import type { Verdict, WorkflowDefinition } from "../shared/types"
import type { Viewer } from "./auth"
import type { ExamplesSummary } from "./chat"
import {
  testFiles,
  testRows,
  todayOf,
  type StoredWorkflow,
  type TestRow,
} from "./db"
import { invalid, notFound, Refusal } from "./errors"
import { reserveForGuest, modelOf, type Counted } from "./limits"
import { completeJson } from "./model"
import { insertRows, listed, orm } from "./orm"
import { makePages, readPageImage, storeAsPage, storePapers } from "./papers"
import { PdfError } from "./pdf"
import { PAPER_IS_DATA } from "./prompts"
import { mergePages } from "./reader"
import { r, runShown, t } from "./samples"
import {
  files,
  readable,
  readJson,
  run_files,
  run_steps,
  RunResult,
  runs,
  test_cases,
} from "./schema"
import { ownZone } from "./settings"
import { createWorkflow } from "./writes"

const MAX_EXAMPLES = 3
/** So that a paper full of words cannot make every later reading long. */
const MAX_PER_PAPER = 6
const MAX_AMOUNTS = 10
const MAX_LABEL = 40

export const KINDS: AmountKind[] = [
  "subtotal",
  "tax",
  "service",
  "discount",
  "total",
  "other",
]

/** Each field once. The first label of a name stays. */
export function amountsOf({ extras }: { extras: ExtraAmount[] }) {
  const byName = new Map<string, ExtraAmount>()
  for (const e of extras)
    if (!byName.has(e.field.name)) byName.set(e.field.name, e)
  return [...byName.values()]
}

// ---------------------------------------------------------------- naming the amounts
/** Letters, digits, spaces and . % ( ) - only, and short. Null when no word is left. */
function cleanLabel(label: string): string | null {
  const clean = label
    .normalize("NFKC")
    .replace(/[^\p{L}\p{M}\p{N} .%()-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_LABEL)
    .trim()
  return /\p{L}/u.test(clean) ? clean : null
}

function amount(
  def: WorkflowDefinition,
  document: string,
  label: string,
  kind: AmountKind,
  /** Named before: the rule may have taken these up since. */
  before: Set<string>
): ExtraAmount {
  // Field names are ASCII. A label in another script gets a name made from its letters
  const words = label
    .toLowerCase()
    .match(/[a-z0-9]+/g)
    ?.join("_")
  // "税 10%" and "割引 10%" leave the same ASCII words, so letters outside ASCII go into the name too
  const rest = /[^\x20-\x7e]/.test(label)
    ? [...label]
        .reduce((h, c) => (h * 31 + c.codePointAt(0)!) >>> 0, 0)
        .toString(36)
    : null
  const slug = [words ?? kind, rest].filter(Boolean).join("_")
  const taken = new Set(def.fields.map((f) => f.name))
  let name = `${document}.also_${slug}`
  for (let n = 2; taken.has(name) && !before.has(name); n++)
    name = `${document}.also_${slug}_${n}`
  return {
    field: {
      name,
      type: "money",
      description: `the amount printed beside the words "${label}"`,
    },
    label,
    kind,
  }
}

const Looked = z.object({
  papers: z.array(
    z.object({
      paper: z.int(),
      amounts: z.array(z.object({ label: z.string(), kind: z.enum(KINDS) })),
    })
  ),
})

/** The picture of each example, which has one page and a known kind. Slow: only for the Durable Object. */
async function pictureOf(env: Env, def: WorkflowDefinition, test: TestRow) {
  const [file, ...more] = testFiles(test)
  const onePage = () =>
    invalid(
      `"${test.name}" has more than one page. The helper works with examples of one page.`
    )
  if (!file || more.length) throw onePage()
  const only = def.documents.length === 1 ? def.documents[0]!.key : null
  const kind = def.documents.find((d) => d.key === (file.document ?? only))
  if (!kind)
    throw invalid(
      `Say which kind of paper "${test.name}" is, and add it again.`
    )
  const row = await orm(env)
    .select({
      id: files.id,
      name: files.name,
      mime: files.mime,
      pages: files.pages,
    })
    .from(files)
    .where(eq(files.id, file.id))
    .get()
  if (!row) throw invalid(`The paper of "${test.name}" is not there any more.`)
  try {
    const pages =
      row.pages ?? (await makePages(env, { ...row, document: file.document }))
    if (pages !== 1) throw onePage()
  } catch (error) {
    throw error instanceof PdfError ? invalid(error.message) : error
  }
  return { test, kind, image: await readPageImage(env, file.id, 1) }
}

/** One request with all pictures. Stores the amounts of each example and gives them all. */
export async function nameAmounts(
  env: Env,
  workflow: StoredWorkflow,
  testIds: string[],
  by: Counted | null
): Promise<{ extras: ExtraAmount[] }> {
  const def = workflow.definition
  if (!testIds.length) throw invalid("Add an example paper first.")
  if (testIds.length > MAX_EXAMPLES)
    throw invalid(
      `The helper works with up to ${MAX_EXAMPLES} example papers. Delete the others first.`
    )
  const tests = await orm(env)
    .select()
    .from(test_cases)
    .where(
      and(
        eq(test_cases.workflow_id, workflow.id),
        inArray(test_cases.id, listed(testIds))
      )
    )
    .orderBy(test_cases.created_at, sql`rowid`)
    .all()
  const papers = []
  for (const test of tests) papers.push(await pictureOf(env, def, test))

  const read = fieldsUsed(def).filter((f) => f.type === "money")
  const answer = await completeJson(modelOf(env, by), {
    prompt: [
      `These are pictures of example papers, one page each, in this order:\n${papers.map((p, i) => `Paper ${i + 1}: ${p.kind.label}. ${p.kind.description}`).join("\n")}`,
      `For each paper, list the printed amounts of money that show how its figures add up: subtotal, tax, service charge, discount, total and the like. Leave out the prices of single items, money handed over and change.${read.length ? ` Leave out these, which are read already:\n${read.map((f) => `- ${f.description}`).join("\n")}` : ""}`,
      "For each amount give 'label', the words printed beside it, copied exactly, and 'kind'. Do not give the amount itself.",
      PAPER_IS_DATA,
    ].join("\n\n"),
    images: papers.map((p) => p.image),
    schema: Looked,
    maxTokens: 1024,
    tag: "look",
  })
  if (!answer)
    throw new Refusal(
      502,
      "model_failed",
      "The AI gave no usable answer. Try again."
    )

  const used = new Set(fieldsUsed(def).map((f) => f.name))
  const names = new Set<string>()
  const all: ExtraAmount[] = []
  for (const [i, { test, kind }] of papers.entries()) {
    // What the rule has taken up stays named, though the model was told to leave it out
    const kept = test.extras.filter((e) => used.has(e.field.name))
    const before = new Set(kept.map((e) => e.field.name))
    const found = (
      answer.papers.find((p) => p.paper === i + 1)?.amounts ?? []
    ).flatMap(({ label, kind: what }) => {
      const clean = cleanLabel(label)
      if (!clean) return []
      const one = amount(def, kind.key, clean, what, before)
      // What the person said it is stands, also when the paper is looked at again
      const said = test.extras.find((e) => e.field.name === one.field.name)
      return [{ ...one, kind: said?.kind ?? one.kind }]
    })
    const extras = amountsOf({
      extras: [
        ...kept,
        ...amountsOf({ extras: found }).slice(0, MAX_PER_PAPER),
      ],
    }).filter((e) => {
      if (!names.has(e.field.name) && names.size >= MAX_AMOUNTS) return false
      names.add(e.field.name)
      return true
    })
    all.push(...extras)
    await orm(env)
      .update(test_cases)
      .set({ extras })
      .where(eq(test_cases.id, test.id))
      .run()
  }
  return { extras: all }
}

/** What a named amount is, as the person says. No model: only the stored names change. */
export async function setKind(
  env: Env,
  viewer: Viewer,
  workflowId: string,
  field: string,
  kind: AmountKind
): Promise<void> {
  const named = (await testRows(env, viewer, workflowId)).filter((test) =>
    test.extras.some((e) => e.field.name === field)
  )
  if (!named.length) throw notFound("amount")
  for (const test of named)
    await orm(env)
      .update(test_cases)
      .set({
        extras: test.extras.map((e) =>
          e.field.name === field ? { ...e, kind } : e
        ),
      })
      .where(eq(test_cases.id, test.id))
      .run()
}

// ---------------------------------------------------------------- for the rule chat
/**
 * What the chat is told of the examples: marks, verdicts and amounts, on one line of JSON. No file name and no
 * item name, and of a label only what cleaning leaves.
 */
export function summarizeExamples(
  def: WorkflowDefinition,
  all: Example[]
): ExamplesSummary {
  const examples = all.slice(0, MAX_EXAMPLES)
  const known = amounts(def, examples)
  const told = examples.map((x, i) => ({
    example: `Example ${i + 1}`,
    mark: x.expected,
    now: evaluate(def, x).verdict,
    amounts: known.flatMap(({ name, kind, extra }) => {
      const cell = x.readings.cells[name]
      if (!cell) return []
      const label =
        x.extras.find((e) => e.field.name === name)?.label ??
        (extra ?? def.fields.find((f) => f.name === name))!.description
      const value = cell.status === "found" ? cell.value : null
      return [
        {
          field: name,
          label: cleanLabel(label),
          kind,
          status: cell.status,
          value: typeof value === "number" ? value : null,
        },
      ]
    }),
  }))
  return {
    summary: `EXAMPLE PAPERS, as JSON:\n${JSON.stringify(told)}`,
    examples,
  }
}

// ---------------------------------------------------------------- the examples
/** The test papers that this person may see, each with its newest finished reading. */
export async function examplesOf(
  env: Env,
  viewer: Viewer,
  workflowId: string
): Promise<Example[]> {
  const tests = await testRows(env, viewer, workflowId)
  // Only labels that were named on a paper this person may see
  const known = amountsOf({ extras: tests.flatMap((test) => test.extras) })
  const rows = await orm(env)
    .select({
      id: t.id,
      result: sql<string>`${r.result}`,
      also_read: r.also_read,
      today: r.today,
      created_at: r.created_at,
    })
    .from(t)
    .innerJoin(
      r,
      sql`${r.id} = (SELECT ${r.id} FROM ${runs} r WHERE ${r.test_case_id} = ${t.id} AND ${r.status} = 'done'
        AND ${runShown(viewer)} ORDER BY ${r.created_at} DESC LIMIT 1)`
    )
    .where(eq(t.workflow_id, workflowId))
    .all()
  const latest = new Map(
    readable(rows, (row) => {
      const result = readJson(RunResult, row.result, "runs.result")
      return [row.id, { ...row, result }] as const
    })
  )
  return tests.flatMap((test): Example[] => {
    const run = latest.get(test.id)
    const readings = run?.result.readings
    if (!run || !readings) return []
    const extras = known.filter(
      ({ field }) =>
        field.name in readings.cells &&
        !readings.missingDocuments.includes(documentOf(field.name))
    )
    const shown = new Set(extras.map((e) => e.field.name))
    const hidden = new Set(
      run.also_read?.map((e) => e.field.name).filter((n) => !shown.has(n))
    )
    const cells = Object.fromEntries(
      Object.entries(readings.cells).filter(([name]) => !hidden.has(name))
    )
    return [
      {
        testId: test.id,
        name: test.name,
        expected: test.expected,
        extras,
        readings: { ...readings, cells },
        matches: run.result.matches,
        answers: run.result.answers,
        today: todayOf(run),
      },
    ]
  })
}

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
  const { definition, tests, amounts } = samples.receipts
  const def = definition as unknown as WorkflowDefinition
  const workflowId = await createWorkflow(
    env,
    { definition: def, public: false },
    guest
  )
  const document = def.documents[0]!.key
  const named = new Set<string>()
  const examples = tests.map((test) => ({
    ...test,
    expected: test.expected as Verdict,
    id: nanoid(),
    runId: nanoid(),
    extras: (amounts as Record<string, { label: string; kind: string }[]>)[
      test.file
    ]!.map((a) => amount(def, document, a.label, a.kind as AmountKind, named)),
  }))
  // All three are read for every amount that one of them has, like `runAll` with `alsoRead`
  const also = amountsOf({ extras: examples.flatMap((e) => e.extras) })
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
    const readings = mergePages(
      def,
      [{ document, page: 1, answer: { fields, tables: {} } }],
      also.map((a) => a.field)
    )
    const today = dayIn(timeZone, at(i))
    const evaluation = evaluate(def, {
      readings,
      matches: [],
      answers: [],
      today,
    })
    return { readings, evaluation, today }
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
        expected: e.expected,
        files: [stored[i]!],
        extras: e.extras,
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
        expected: e.expected,
        test_case_id: e.id,
        result: {
          readings: done[i]!.readings,
          matches: [],
          answers: [],
          evaluation: done[i]!.evaluation,
        },
        also_read: also,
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
