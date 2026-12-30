/** Everything the model does with papers: tell them apart, read values, match names and answer narrow questions. */
import { documentOf, fieldsUsed } from "../shared/derive"
import { sameRow } from "../shared/engine"
import type {
  AskAnswer,
  Cell,
  CellStatus,
  DocumentKind,
  Evaluation,
  Field,
  FieldType,
  MatchSet,
  Readings,
  ScalarField,
  TableField,
  TableReading,
  WorkflowDefinition,
} from "../shared/types"
import { numberStyle, parseCell, sameText } from "../shared/values"
import { z } from "zod"
import { completeJson, type Image, type Model } from "./model"
import { numbered, PAPER_IS_DATA } from "./prompts"

// ---------------------------------------------------------------- sorting
/** One request per file. The first page is enough to know a paper. Null means not sure. */
export async function sortDocuments(
  model: Model,
  documents: DocumentKind[],
  files: Image[][]
): Promise<(string | null)[]> {
  const prompt = [
    `Which of these kinds does this paper belong to?\n${documents.map((d) => `- ${d.key}: ${d.label}. ${d.description}`).join("\n")}`,
    "Answer not_sure if the paper fits none of the kinds, fits more than one equally well, or cannot be read well enough to tell. Do not pick the nearest kind just to give an answer.",
    "First list in 'cues' up to three short pieces of text copied from the paper that show what it is, then give 'class'.",
    PAPER_IS_DATA,
  ].join("\n\n")
  const schema = z.object({
    // Told to the model and not checked: more cues would spoil nothing
    cues: z.array(z.string()).meta({ maxItems: 3 }),
    class: z.enum([...documents.map((d) => d.key), "not_sure"]),
  })
  const kinds: (string | null)[] = []
  for (const pages of files) {
    const answer = pages.length
      ? await completeJson(model, {
          prompt,
          images: pages.slice(0, 1),
          schema,
          maxTokens: 512,
          tag: "sort",
        })
      : null
    kinds.push(answer && answer.class !== "not_sure" ? answer.class : null)
  }
  return kinds
}

// ---------------------------------------------------------------- reading one page
const CELL = z.object({
  status: z.enum(["found", "missing", "unreadable", "ambiguous"]),
  value: z.string().nullable(),
})
type RawCell = z.infer<typeof CELL>
const cellsOf = (fields: { name: string }[]) =>
  z.object(Object.fromEntries(fields.map((f) => [f.name, CELL])))
/** Doubt belongs to each thing we ask for, never to the page: a blurred shop name says nothing about the item rows. */
const tableOf = (t: TableField) =>
  // The status comes last, so that it is judged with the rows already written down
  z.object({
    rows: z.array(cellsOf(t.columns)),
    /** Words for people: what could hide a row. Only the status decides. */
    doubt: z.string(),
    status: z.enum(["found", "missing", "unreadable"]),
  })
type RawTable = z.infer<ReturnType<typeof tableOf>>
type PageAnswer = {
  fields: Record<string, RawCell>
  tables: Record<string, RawTable>
}
/** Plain JSON, so a finished step can be saved. `answer` is null when the page could not be read at all. */
export interface PageReading {
  document: string
  page: number
  answer: PageAnswer | null
}

const isTable = (f: Field): f is TableField => f.type === "table"
/** What the rule needs of this paper. */
export const neededFrom = (
  def: WorkflowDefinition,
  document: string
): Field[] => fieldsUsed(def).filter((f) => documentOf(f.name) === document)

const HINTS: Record<FieldType, string> = {
  text: "",
  number: " (number as printed)",
  money: " (amount as printed)",
  date: " (date as printed)",
  boolean:
    " (yes or no. For a signature, stamp or tick box: yes if it is there, no if its place on this page is empty, missing if this page has no place for it. A signature need not be readable: a scrawl on its line is found, yes)",
}
const describe = (f: { name: string; type: FieldType; description: string }) =>
  `- ${f.name}: ${f.description}${HINTS[f.type]}`

function readPrompt(
  kind: DocumentKind | undefined,
  scalars: ScalarField[],
  tables: TableField[]
) {
  return [
    `This image is one page of a paper: ${kind?.label ?? "document"}. ${kind?.description ?? ""}`.trim(),
    scalars.length &&
      `Read these values into fields:\n${scalars.map(describe).join("\n")}`,
    tables.length &&
      `Read these tables into tables. In rows, return one entry for each item row in printed order, even if some values are missing or obscured. Exclude headings and totals.\n${tables
        .map(
          (t) =>
            `${t.name}: ${t.description}. Values per row:\n${t.columns.map(describe).join("\n")}`
        )
        .join("\n")}`,
    "Use status found only for fully visible values, with value as the exact text printed, including signs, commas and points. For a value absent from this page use missing, for one that is cut off, covered or illegible use unreadable, and for multiple possible readings use ambiguous. Use null for all three. Never infer, calculate, copy from another field or guess. A missing value is a correct answer.",
    "Use missing only if you can see that the value is not there. If its place is covered, blurred, cut off or illegible, use unreadable, also when its label can be read. The same holds for each value in a table row.",
    tables.length &&
      "For each table, write its rows first. Then look only at the area where its rows are printed, from the first row to the last, including gaps, covered strips and the page edge. In doubt, say in a few words what could hide a row there, for example: a finger covers the row under Chocolate cake. Leave it empty if nothing does. Then give status: unreadable if any row may be covered, cut off or illegible; missing if this page clearly has no such table; otherwise found. Still return the rows you can read. A table that continues on another page is still found, and so is one with marks, folds or shadows that leave its rows legible.",
    "Ignore damage anywhere else, such as the shop name, address, logo, header or footer. It changes no status and is not mentioned.",
    PAPER_IS_DATA,
  ]
    .filter(Boolean)
    .join("\n\n")
}

export async function readPage(
  model: Model,
  def: WorkflowDefinition,
  {
    document,
    page,
    image,
  }: {
    document: string
    page: number
    image: Image
  }
): Promise<PageReading> {
  const needed = neededFrom(def, document)
  const tables = needed.filter(isTable)
  const scalars = needed.filter((f): f is ScalarField => !isTable(f))
  // A paper used only for questions has nothing to read
  if (!needed.length)
    return {
      document,
      page,
      answer: { fields: {}, tables: {} },
    }

  // No empty "tables": the model now and then wrote blanks after it until the limit
  const schema = z.object({
    fields: cellsOf(scalars),
    ...(tables.length && {
      tables: z.object(
        Object.fromEntries(tables.map((t) => [t.name, tableOf(t)]))
      ),
    }),
  })
  const answer = await completeJson(model, {
    prompt: readPrompt(
      def.documents.find((d) => d.key === document),
      scalars,
      tables
    ),
    images: [image],
    schema,
    // Four values took at most 140
    maxTokens: tables.length ? 8192 : 512 + 128 * scalars.length,
    tag: `read:${document}`,
  })
  return {
    document,
    page,
    answer: answer && ({ tables: {}, ...answer } as PageAnswer),
  }
}

// ---------------------------------------------------------------- merging pages
const UNREADABLE: RawCell = { status: "unreadable", value: null }

/** A run that began before the last update may have saved pages with one doubt for the whole page. It keeps that doubt. */
type OldAnswer = {
  fields: Record<string, RawCell>
  tables: Record<string, Record<string, RawCell>[]>
  page_complete: "yes" | "no" | "not_sure"
  page_note: string
}
function upToDate(reading: PageReading): PageReading {
  const saved = reading.answer as PageAnswer | OldAnswer | null
  if (!saved || !("page_complete" in saved)) return reading
  const hidden = saved.page_complete !== "yes"
  const each = <T, U>(o: Record<string, T>, f: (v: T) => U) =>
    Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v)]))
  return {
    ...reading,
    answer: {
      fields: each(saved.fields, (cell) =>
        hidden && cell.status === "missing" ? UNREADABLE : cell
      ),
      tables: each(saved.tables, (rows) => ({
        rows,
        doubt: saved.page_note,
        status: hidden ? "unreadable" : rows.length ? "found" : "missing",
      })),
    },
  }
}

export function mergePages(
  def: WorkflowDefinition,
  saved: PageReading[]
): Readings {
  const pages = saved.map(upToDate)
  const readings: Readings = { cells: {}, tables: {}, missingDocuments: [] }
  for (const { key } of def.documents) {
    const own = pages
      .filter((p) => p.document === key)
      .sort((a, b) => a.page - b.page)
    if (!own.length) readings.missingDocuments.push(key)
    const needed = neededFrom(def, key)
    const style = numberStyle(own.flatMap((p) => numbersOn(p, needed)))
    const parse = (type: FieldType, raw: RawCell, page: number): Cell => ({
      ...parseCell(
        type,
        raw.status,
        raw.status === "found" ? raw.value : null,
        style
      ),
      page,
    })
    for (const f of needed) {
      if (isTable(f)) readings.tables[f.name] = mergeTable(f, own, parse)
      else
        readings.cells[f.name] = mergeCells(
          f.type,
          own.map((p) =>
            parse(f.type, p.answer?.fields[f.name] ?? UNREADABLE, p.page)
          )
        )
    }
  }
  return readings
}

/** All printed numbers of a page. Together they show whether "26.250" is 26.25 or 26250. */
function numbersOn({ answer }: PageReading, needed: Field[]): string[] {
  if (!answer) return []
  const isNumber = (f: { type: string }) =>
    f.type === "number" || f.type === "money"
  return needed
    .flatMap((f) =>
      isTable(f)
        ? (answer.tables[f.name]?.rows ?? []).flatMap((row) =>
            f.columns.filter(isNumber).map((c) => row[c.name])
          )
        : isNumber(f)
          ? [answer.fields[f.name]]
          : []
    )
    .flatMap((cell) =>
      cell?.status === "found" && cell.value ? [cell.value] : []
    )
}

/** Doubt on any page wins over a value: the other page may say something else. */
function mergeCells(type: FieldType, cells: Cell[]): Cell {
  const first = (status: CellStatus) => cells.find((c) => c.status === status)
  const found = cells.filter((c) => c.status === "found")
  const same = (c: Cell) =>
    type === "text" ? sameText(String(c.value)) : c.value
  if (new Set(found.map(same)).size > 1)
    return {
      status: "ambiguous",
      value: null,
      source: found.map((c) => c.source).join(" / "),
    }
  return (
    first("ambiguous") ??
    first("unreadable") ??
    found[0] ??
    first("missing") ?? { status: "missing", value: null, source: null }
  )
}

type Rows = TableReading["rows"]
const sameRows = (a: Rows, b: Rows) =>
  a.length === b.length && a.every((row, i) => sameRow(row, b[i]))
/** `a` ends with the rows that `b` begins with: at least `min` of them. */
const runsInto = (a: Rows, b: Rows, min: number) =>
  a.some(
    (_, i) =>
      a.length - i >= min && sameRows(a.slice(i), b.slice(0, a.length - i))
  )
const isPartOf = (a: Rows, b: Rows) =>
  a.length > 1 && b.some((_, i) => sameRows(a, b.slice(i, i + a.length)))
/**
 * Two photos of one long table often show some rows both times. A paper may also repeat rows for good reasons,
 * so this only raises a doubt. One equal row counts only where the pages meet: further away it is an ordinary repeat.
 */
const mayOverlap = (before: Rows, rows: Rows, adjacent: boolean) =>
  runsInto(before, rows, adjacent ? 1 : 2) ||
  runsInto(rows, before, 2) ||
  isPartOf(rows, before) ||
  isPartOf(before, rows) ||
  (before.length > 0 && sameRows(before, rows))

/** Why rows of this table may be missing from what was read on one page, or null. */
function rowDoubt(page: number, table: RawTable | undefined): string | null {
  if (!table) return `Page ${page} could not be read.`
  const { rows, doubt, status } = table
  if (status === "unreadable")
    return doubt.trim() || `A row on page ${page} may be hidden.`
  // The answer contradicts itself: no table but rows, or a table without any
  if ((status === "missing") !== (rows.length === 0))
    return `It is not clear which rows are on page ${page}.`
  return null
}

function mergeTable(
  table: TableField,
  pages: PageReading[],
  parse: (type: FieldType, raw: RawCell, page: number) => Cell
): TableReading {
  const notes: string[] = []
  const seen: { page: number; rows: Rows }[] = []
  for (const { page, answer } of pages) {
    const read = answer?.tables[table.name]
    const doubt = rowDoubt(page, read)
    if (doubt) notes.push(doubt)
    const rows = (read?.rows ?? []).map((row) =>
      Object.fromEntries(
        table.columns.map((c) => [
          c.name,
          parse(c.type, row[c.name] ?? UNREADABLE, page),
        ])
      )
    )
    if (!rows.length) continue
    const twin = seen.find((s) => mayOverlap(s.rows, rows, s === seen.at(-1)))
    if (twin)
      notes.push(
        `Pages ${twin.page} and ${page} show the same rows, so some may have been read twice.`
      )
    seen.push({ page, rows })
  }
  const rows = seen.flatMap((s) => s.rows)
  const complete = pages.length > 0 && notes.length === 0
  return notes.length
    ? { rows, complete, note: notes.join(" ") }
    : { rows, complete }
}

// ---------------------------------------------------------------- matching names
const SAME_RULE =
  "Two lines match only if they are the same product or thing. Wording, word order, abbreviations and unit spelling may differ. A different size, grade, colour, rating, material or pack size is a different product: leave both unmatched."
const MATCH_EXAMPLE = `Example: 'Garden Hose 1/2 inch 30 m' and 'Hose Pipe (Garden) 30mtr, 1/2"' match. 'Garden Hose 1/2 inch 30 m' and 'Garden Hose 3/4 inch 30 m' do not match.`

export async function matchRows(
  model: Model,
  {
    from,
    to,
    fromNames,
    toNames,
  }: { from: string; to: string; fromNames: string[]; toNames: string[] }
): Promise<MatchSet> {
  if (!fromNames.length || !toNames.length) return { from, to, pairs: [] }
  const answer = await completeJson(model, {
    prompt: [
      "Below are the item lines of two papers, list A and list B. Match the items that belong together. Give one entry per line of list A: its number in 'from', and in 'to' the numbers of the matching lines of list B, or an empty list if there are none.",
      SAME_RULE,
      MATCH_EXAMPLE,
      "Set 'sure' to false if you are not certain. Line numbers start at 1: the first line of each list is line 1, never 0.",
      PAPER_IS_DATA,
      `List A:\n${numbered(fromNames)}`,
      `List B:\n${numbered(toNames)}`,
    ].join("\n\n"),
    images: [],
    schema: z.object({
      matches: z.array(
        z.object({
          from: z.int(),
          to: z.array(z.int()),
          sure: z.boolean(),
        })
      ),
    }),
    maxTokens: 512 + 48 * fromNames.length,
    tag: `match:${from}:${to}`,
  })

  // A row that is left out counts as unknown. So does one with a wrong number, no name, or two entries.
  const named = (names: string[], n: number) => Boolean(names[n - 1]?.trim())
  const matches = answer?.matches ?? []
  const pairs = matches
    .filter(
      (m) =>
        named(fromNames, m.from) &&
        m.to.every((n) => named(toNames, n)) &&
        matches.filter((other) => other.from === m.from).length === 1
    )
    .map((m) => ({
      from: m.from - 1,
      to: [...new Set(m.to)].map((n) => n - 1),
      sure: m.sure,
    }))
  return { from, to, pairs }
}

// ---------------------------------------------------------------- narrow questions
export async function answerAsk(
  model: Model,
  ask: { id: string; documents: string[]; question: string },
  images: Image[]
): Promise<AskAnswer> {
  const answer = images.length
    ? await completeJson(model, {
        prompt: [
          `Question: ${ask.question}`,
          "Answer yes, no or not_sure from the papers. Give a short reason and, in 'evidence', the words from the papers you relied on, copied exactly.",
          "Use not_sure when the papers do not settle the question: the needed information is absent, cannot be read, or supports both answers. Use yes or no only when what you see settles it.",
          "Write the evidence first, then the reason, and only then the answer.",
          PAPER_IS_DATA,
        ].join("\n\n"),
        images,
        schema: z.object({
          evidence: z.string(),
          reason: z.string(),
          answer: z.enum(["yes", "no", "not_sure"]),
        }),
        maxTokens: 1024,
        tag: `ask:${ask.id}`,
      })
    : null
  if (!answer)
    return {
      id: ask.id,
      answer: "not_sure",
      reason: "The AI gave no usable answer.",
      evidence: "",
    }
  return {
    id: ask.id,
    answer: answer.answer,
    reason: answer.reason,
    evidence: answer.evidence,
  }
}

// ---------------------------------------------------------------- after reading
export async function matchTables(
  model: Model,
  def: WorkflowDefinition,
  readings: Readings,
  { from, to }: { from: string; to: string }
): Promise<MatchSet> {
  const names = (table: string) => {
    const column = def.fields.find(
      (f): f is TableField => f.name === table && f.type === "table"
    )?.itemColumn
    return (readings.tables[table]?.rows ?? []).map((row) => {
      const cell = column === undefined ? undefined : row[column]
      return cell?.status === "found"
        ? (cell.source ?? String(cell.value))
        : null
    })
  }
  const [mine, theirs] = [names(from), names(to)]
  const shown = (list: (string | null)[]) =>
    list.map((name) => name ?? "(cannot be read)")
  const set = await matchRows(model, {
    from,
    to,
    fromNames: shown(mine),
    toNames: shown(theirs),
  })
  // A name nobody could read proves nothing, whatever the model says
  const pairs = set.pairs.filter(
    (p) => mine[p.from] !== null && p.to.every((i) => theirs[i] !== null)
  )
  return { ...set, pairs }
}

/** A paper nobody could recognise may be the one that seems to be missing, so it can never lead to a sure answer. */
export function withStrangers(
  result: Evaluation,
  readings: Readings,
  files: { name: string; document: string | null }[],
  { documents }: WorkflowDefinition
): Evaluation {
  const stranger = files.find((f) => f.document === null)
  if (
    !stranger ||
    (result.verdict === "problem" && !readings.missingDocuments.length)
  )
    return result
  const text =
    documents.length > 1
      ? `It is not clear what kind of paper "${stranger.name}" is.`
      : `"${stranger.name}" could not be recognised as "${documents[0].label}", the only kind of paper this workflow checks, so it was not read.`
  return {
    verdict: "not_sure",
    reason: text,
    findings: [{ verdict: "not_sure", text, refs: [] }, ...result.findings],
  }
}
