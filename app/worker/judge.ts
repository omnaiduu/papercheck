/**
 * Tries a rule on the papers of a conversation, with the same reading, matching, questions and engine as a run.
 * What was read is remembered for each paper, so a change that needs no new value asks the model nothing.
 * No database and no Worker in here: scripts/try-chat.mjs runs it in Node.
 */
import { asksNeeded, matchesNeeded } from "../shared/derive"
import { evaluate } from "../shared/engine"
import type { PaperResult } from "../shared/chat-types"
import type {
  EvaluationInput,
  Field,
  Verdict,
  WorkflowDefinition,
} from "../shared/types"
import { ModelError, type Image, type Model } from "./model"
import {
  answerAsk,
  matchRows,
  matchTables,
  mergePages,
  neededFrom,
  readPage,
  sortDocuments,
  withStrangers,
  type PageReading,
} from "./reader"

export interface DeskPaper {
  id: string
  number: number
  /** What the person said of it, or null. */
  mark: "pass" | "problem" | null
  files: { id: string; name: string; pages: number }[]
}
/** What was found on a paper before: our own values, under a key that says what was asked. */
export type Memory = Record<string, unknown>
export interface Desk {
  papers: DeskPaper[]
  image(fileId: string, page: number): Promise<Image>
  memory(paper: DeskPaper): Memory
  /** Called after something new was remembered. */
  keep(paper: DeskPaper): Promise<void>
  /** The others become pages of the first. Called before `papers` changes. */
  join(first: DeskPaper, others: DeskPaper[]): Promise<void>
}
export interface Judged {
  paper: DeskPaper
  result: PaperResult
  /** Null when the model failed. */
  input: EvaluationInput | null
  /** The kind of each file of the paper. */
  kinds: (string | null)[]
}

/** What one value of one page was asked for. */
export const readKey = (fileId: string, page: number, field: Field) =>
  `read:${fileId}:${page}:${JSON.stringify(field)}`

const UNREAD = "The AI could not read this paper just now. Try again."
type Answers<T extends (...args: never[]) => unknown> = Awaited<ReturnType<T>>

/** With `model` null nothing is asked, and the answer is null when something is not known yet. */
export async function judge(
  def: WorkflowDefinition,
  desk: Desk,
  model: Model | null,
  today: string
): Promise<Judged[] | null> {
  const known = def.documents.map((d) => d.key)
  let missing = false
  async function once<T>(
    paper: DeskPaper,
    key: string,
    ask: (model: Model) => Promise<T>,
    worthKeeping: (value: T) => boolean = () => true
  ): Promise<T | undefined> {
    const memory = desk.memory(paper)
    if (key in memory) return memory[key] as T
    if (!model) {
      missing = true
      return undefined
    }
    const value = await ask(model)
    if (worthKeeping(value)) {
      memory[key] = value
      await desk.keep(paper)
    }
    return value
  }
  const images = (files: DeskPaper["files"]) =>
    Promise.all(
      files.flatMap((f) =>
        Array.from({ length: f.pages }, (_, i) => desk.image(f.id, i + 1))
      )
    )

  async function kindsOf(paper: DeskPaper): Promise<(string | null)[]> {
    // With one kind a paper is that kind, as when it is sent to the workflow
    if (known.length === 1) return paper.files.map(() => known[0]!)
    const asked = JSON.stringify(def.documents)
    const kinds: (string | null)[] = []
    for (const file of paper.files) {
      const kind = await once(
        paper,
        `kind:${file.id}:${asked}`,
        async (m) =>
          (
            await sortDocuments(m, def.documents, [
              [await desk.image(file.id, 1)],
            ])
          )[0] ?? null
      )
      kinds.push(kind ?? null)
    }
    return kinds
  }

  /** One check: the pages of these papers together. */
  async function check(
    group: { paper: DeskPaper; kinds: (string | null)[] }[]
  ) {
    const files = group.flatMap((g) =>
      g.paper.files.map((f, i) => ({
        ...f,
        document: g.kinds[i]!,
        paper: g.paper,
      }))
    )
    const pages: PageReading[] = []
    const next: Record<string, number> = {}
    for (const file of files) {
      const { document, paper } = file
      if (!document) continue
      for (let p = 1; p <= file.pages; p++) {
        const page = (next[document] = (next[document] ?? 0) + 1)
        const needed = neededFrom(def, document)
        const keys = needed.map((f) => readKey(file.id, p, f))
        const memory = desk.memory(paper)
        const answer: NonNullable<PageReading["answer"]> = {
          fields: {},
          tables: {},
        }
        if (keys.every((k) => k in memory)) {
          needed.forEach((f, i) => {
            const at = f.type === "table" ? answer.tables : answer.fields
            at[f.name] = memory[keys[i]!] as never
          })
          pages.push({ document, page, answer })
          continue
        }
        if (!model) {
          missing = true
          continue
        }
        const read = await readPage(model, def, {
          document,
          page,
          image: await desk.image(file.id, p),
        })
        if (read.answer) {
          needed.forEach((f, i) => {
            const at = f.type === "table" ? "tables" : "fields"
            memory[keys[i]!] = read.answer![at][f.name]
          })
          await desk.keep(paper)
        }
        pages.push(read)
      }
    }
    const readings = mergePages(def, pages)
    const first = group[0]!.paper
    const matches: Answers<typeof matchRows>[] = []
    for (const pair of matchesNeeded(def)) {
      const rows = [pair.from, pair.to].map((t) => readings.tables[t]?.rows)
      const set = await once(
        first,
        `match:${JSON.stringify([pair, rows])}`,
        (m) => matchTables(m, def, readings, pair)
      )
      if (set) matches.push(set)
    }
    const answers: Answers<typeof answerAsk>[] = []
    for (const ask of asksNeeded(def)) {
      const of = ask.documents.map((d) => files.filter((f) => f.document === d))
      if (of.some((list) => !list.length)) continue
      const shown = of.flat()
      const answer = await once(
        first,
        `ask:${JSON.stringify([ask, shown.map((f) => f.id)])}`,
        async (m) => answerAsk(m, ask, await images(shown))
      )
      if (answer) answers.push(answer)
    }
    const input = { readings, matches, answers, today }
    return {
      input,
      evaluation: withStrangers(evaluate(def, input), readings, files, def),
    }
  }

  const sorted: { paper: DeskPaper; kinds: (string | null)[] }[] = []
  const unread = new Set<DeskPaper>()
  const failed = (error: unknown) => {
    // A used up day ends the turn with its own words
    if (!(error instanceof ModelError) || error.code === "daily_limit")
      throw error
  }
  for (const paper of desk.papers)
    try {
      sorted.push({ paper, kinds: await kindsOf(paper) })
    } catch (error) {
      failed(error)
      unread.add(paper)
      sorted.push({ paper, kinds: paper.files.map(() => null) })
    }
  // A rule about several kinds of paper: when no kind is there twice, the papers belong together
  const holders = known.map(
    (k) => sorted.filter((s) => s.kinds.includes(k)).length
  )
  const together = known.length > 1 && holders.every((n) => n <= 1)
  const out: Judged[] = []
  for (const group of together ? [sorted] : sorted.map((s) => [s])) {
    if (!group.length) continue
    let got: Awaited<ReturnType<typeof check>> | null = null
    if (!group.some((g) => unread.has(g.paper)))
      try {
        got = await check(group)
      } catch (error) {
        failed(error)
      }
    for (const { paper, kinds } of group) {
      const verdict: Verdict = got?.evaluation.verdict ?? "not_sure"
      out.push({
        paper,
        kinds,
        input: got?.input ?? null,
        result: {
          paperId: paper.id,
          number: paper.number,
          verdict,
          reason: got?.evaluation.reason ?? UNREAD,
          findings: (got?.evaluation.findings ?? [])
            .filter((f) => f.verdict !== "pass")
            .slice(0, 4)
            .map((f) => f.text),
          values: got ? printed(def, got.input, kinds) : {},
        },
      })
    }
  }
  return missing ? null : out.sort((a, b) => a.paper.number - b.paper.number)
}

/** The single values found on a paper of these kinds, as printed. */
const printed = (
  def: WorkflowDefinition,
  { readings }: EvaluationInput,
  kinds: (string | null)[]
) =>
  Object.fromEntries(
    def.fields.flatMap((f) => {
      const cell = readings.cells[f.name]
      return cell?.status === "found" &&
        cell.source &&
        kinds.includes(f.name.split(".")[0]!)
        ? [[f.description, cell.source.slice(0, 100)]]
        : []
    })
  )
