import type {
  Cell,
  FieldType,
  RunDetail,
  StepKind,
  Verdict,
} from "@shared/types"
import { cellText } from "@/lib/format"

export interface Editing {
  on: boolean
  corrections: Record<string, string>
  set: (ref: string, value: string | null) => void
}
/** What every part of the result page needs to connect values, findings and pages. */
export interface ResultView {
  run: RunDetail
  editing: Editing
  /** Values behind a problem or a doubt, by reference. */
  touched: Map<string, "problem" | "not_sure">
  /** Values that belong to what the mouse is on. */
  linked: string[]
  link: (refs: string[]) => void
  /** The value the person looks up on the paper. */
  shown: string | null
  /** Turns to the page of a value, and scrolls to it unless `scroll` is false. */
  show: (ref: string, scroll?: boolean) => void
}

/** What the app is doing, while a step runs. */
export const stepNow: Record<StepKind, string> = {
  prepare: "Preparing the pages",
  sort: "Sorting the papers",
  read: "Reading the papers",
  match: "Matching the items",
  ask: "Asking the AI question",
  decide: "Applying your rule",
  act: "Sending the result",
}

/** Problems first, then doubts, then what passed. */
const order: Record<Verdict, number> = { problem: 0, not_sure: 1, pass: 2 }
export const sortedFindings = (run: RunDetail) =>
  [...(run.evaluation?.findings ?? [])].sort(
    (a, b) => order[a.verdict] - order[b.verdict]
  )

export function touchedValues(run: RunDetail): ResultView["touched"] {
  const touched: ResultView["touched"] = new Map()
  for (const { verdict, refs } of sortedFindings(run))
    if (verdict !== "pass")
      for (const ref of refs) if (!touched.has(ref)) touched.set(ref, verdict)
  return touched
}

export const cellRef = (table: string, row: number, col: string) =>
  `${table}[${row}].${col}`

export function cellOf(run: RunDetail, ref: string) {
  const inTable = /^(.+)\[(\d+)\]\.(.+)$/.exec(ref)
  return inTable
    ? run.readings?.tables[inTable[1]!]?.rows[Number(inTable[2])]?.[inTable[3]!]
    : run.readings?.cells[ref]
}

export interface Page {
  key: string
  url: string
  file: string
  document: string | null
}
export const pagesOf = (run: RunDetail): Page[] =>
  run.files.flatMap((f) =>
    f.pages.map((p) => ({
      key: `${f.id}-${p.page}`,
      url: p.url,
      file: f.name,
      document: f.document,
    }))
  )
/** The page a value was read from. Pages are counted per kind of paper, over all its files. */
export function pageOf(run: RunDetail, ref: string) {
  const own = pagesOf(run).filter((p) => p.document === ref.split(".")[0])
  return own[(cellOf(run, ref)?.page ?? 1) - 1] ?? own[0]
}
export const documentLabel = (run: RunDetail, key: string | null) =>
  run.definition.documents.find((d) => d.key === key)?.label ?? "Not recognised"

/** What is printed, when that says more than the value: "GBP 212" and "(50)" do, "212.00" and "signed" do not. */
export function printed(
  { value, source }: Pick<Cell, "value" | "source">,
  type: FieldType
) {
  if (source === null || typeof value === "boolean") return null
  if (typeof value === "number" && Number(source.replace(/,/g, "")) === value)
    return null
  return source === cellText(value, type) ? null : source
}

/** What to look for on the page, such as "Security deposit: 67,500". */
export function lookFor(run: RunDetail, ref: string) {
  const cell = cellOf(run, ref)
  if (!cell) return null
  const [, name = ref, row, col] = /^(.+?)(?:\[(\d+)\]\.(.+))?$/.exec(ref) ?? []
  const field = run.definition.fields.find((f) => f.name === name)
  const column =
    field?.type === "table"
      ? field.columns.find((c) => c.name === col)
      : undefined
  const read = column ?? field
  if (!read || read.type === "table") return null
  const what = column
    ? `${column.description}, row ${Number(row) + 1}`
    : read.description
  const there = cell.original ?? cell
  if (there.status === "found")
    return `${what}: ${printed(there, read.type) ?? cellText(there.value, read.type)}`
  return `${what}: ${there.status === "missing" ? "not on the paper" : "hard to read"}`
}
