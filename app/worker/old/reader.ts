/** Everything the model does with papers: tell them apart, read values, match names and answer narrow questions. */
import { documentOf, fieldsUsed } from "../../shared/derive"
import { sameRow } from "../../shared/engine"
import type {
  AskAnswer,
  Cell,
  CellStatus,
  DocumentKind,
  Field,
  FieldType,
  MatchSet,
  Readings,
  ScalarField,
  TableField,
  TableReading,
  WorkflowDefinition,
} from "../../shared/types"
import { numberStyle, parseCell, sameText } from "../../shared/values"
import {
  completeJson,
  listOf,
  object,
  oneOf,
  TEXT,
  type Image,
  type JsonSchema,
  type Model,
} from "./model"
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
  const schema = object({
    cues: { ...listOf(TEXT), maxItems: 3 },
    class: oneOf(...documents.map((d) => d.key), "not_sure"),
  })
  const kinds: (string | null)[] = []
  for (const pages of files) {
    const answer = pages.length
      ? await completeJson<{ class: string }>(model, {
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
type RawCell = { status: CellStatus; value: string | null }
type PageAnswer = {
  fields: Record<string, RawCell>
  tables: Record<string, Record<string, RawCell>[]>
  page_complete: "yes" | "no" | "not_sure"
  page_note: string
}
/** Plain JSON, so a finished step can be saved. `answer` is null when the page could not be read at all. */
export interface PageReading {
  document: string
  page: number
  answer: PageAnswer | null
}

const isTable = (f: Field): f is TableField => f.type === "table"
const neededFrom = (def: WorkflowDefinition, document: string) =>
  fieldsUsed(def).filter((f) => documentOf(f.name) === document)

const CELL = object({
  status: oneOf("found", "missing", "unreadable", "ambiguous"),
  value: { type: ["string", "null"] },
})
const cellsOf = (fields: { name: string }[]) =>
  object(Object.fromEntries(fields.map((f) => [f.name, CELL])))

const HINTS: Record<FieldType, string> = {
  text: "",
  number: " (number as printed)",
  money: " (amount as printed)",
  date: " (date as printed)",
  boolean:
    " (yes or no. For a signature, stamp or tick box: yes if it is there, no if its place on this page is empty, missing if this page has no place for it)",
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
      `Read these tables into tables. Return one entry for each item row in printed order, even if some values are missing or obscured. Exclude headings and totals. Return an empty list if the table is not on this page.\n${tables
        .map(
          (t) =>
            `${t.name}: ${t.description}. Values per row:\n${t.columns.map(describe).join("\n")}`
        )
        .join("\n")}`,
    "Use status found only for fully visible values, with value as the exact text printed, including signs, commas and points. For a value absent from this page use missing, for one that is cut off, covered or illegible use unreadable, and for multiple possible readings use ambiguous. Use null for all three. Never infer, calculate, copy from another field or guess. A missing value is a correct answer.",
    "Then look over the whole page, including its edges. page_complete is yes if everything asked for above is fully visible and legible, no if any part of it is covered, cut off or illegible, and not_sure if you cannot tell. Marks, folds, shadows or poor quality that leave it legible still count as yes, and so does a table that goes on to another page. Say in page_note, in one short sentence, what affects reading, or leave it empty.",
    PAPER_IS_DATA,
  ]
    .filter(Boolean)
    .join("\n\n")
}

export async function readPage(
  model: Model,
  def: WorkflowDefinition,
  { document, page, image }: { document: string; page: number; image: Image }
): Promise<PageReading> {
  const needed = neededFrom(def, document)
  const tables = needed.filter(isTable)
  const scalars = needed.filter((f): f is ScalarField => !isTable(f))
  // A paper used only for questions has nothing to read
  if (!needed.length)
    return {
      document,
      page,
      answer: { fields: {}, tables: {}, page_complete: "yes", page_note: "" },
    }

  const schema: JsonSchema = object({
    fields: cellsOf(scalars),
    tables: object(
      Object.fromEntries(
        tables.map((t) => [t.name, listOf(cellsOf(t.columns))])
      )
    ),
    page_complete: oneOf("yes", "no", "not_sure"),
    page_note: TEXT,
  })
  const answer = await completeJson<PageAnswer>(model, {
    prompt: readPrompt(
      def.documents.find((d) => d.key === document),
      scalars,
      tables
    ),
    images: [image],
    schema,
    maxTokens: tables.length ? 8192 : 2048,
    tag: `read:${document}`,
  })
  return { document, page, answer }
}

// ---------------------------------------------------------------- merging pages
const UNREADABLE: RawCell = { status: "unreadable", value: null }

export function mergePages(
  def: WorkflowDefinition,
  pages: PageReading[]
): Readings {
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
      else {
        const cell = mergeCells(
          f.type,
          own.map((p) =>
            parse(f.type, p.answer?.fields[f.name] ?? UNREADABLE, p.page)
          )
        )
        // Nobody can say that a value is missing while a part of the paper is hidden
        const hidden = own.some((p) => p.answer?.page_complete !== "yes")
        if (cell.status === "missing" && hidden) cell.status = "unreadable"
        readings.cells[f.name] = cell
      }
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
        ? (answer.tables[f.name] ?? []).flatMap((row) =>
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

function mergeTable(
  table: TableField,
  pages: PageReading[],
  parse: (type: FieldType, raw: RawCell, page: number) => Cell
): TableReading {
  const notes: string[] = []
  const seen: { page: number; rows: Rows }[] = []
  for (const { page, answer } of pages) {
    if (!answer) notes.push(`Page ${page} could not be read.`)
    else if (answer.page_complete !== "yes")
      notes.push(
        answer.page_note.trim() || `Page ${page} may not be fully visible.`
      )
    const rows = (answer?.tables[table.name] ?? []).map((row) =>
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
  const answer = await completeJson<{
    matches: { from: number; to: number[]; sure: boolean }[]
  }>(model, {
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
    schema: object({
      matches: listOf(
        object({
          from: { type: "integer" },
          to: listOf({ type: "integer" }),
          sure: { type: "boolean" },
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
    ? await completeJson<Omit<AskAnswer, "id">>(model, {
        prompt: [
          `Question: ${ask.question}`,
          "Answer yes, no or not_sure from the papers. Give a short reason and, in 'evidence', the words from the papers you relied on, copied exactly.",
          "Use not_sure when the papers do not settle the question: the needed information is absent, cannot be read, or supports both answers. Use yes or no only when what you see settles it.",
          "Write the evidence first, then the reason, and only then the answer.",
          PAPER_IS_DATA,
        ].join("\n\n"),
        images,
        schema: object({
          evidence: TEXT,
          reason: TEXT,
          answer: oneOf("yes", "no", "not_sure"),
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
