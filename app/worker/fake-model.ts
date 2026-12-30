/**
 * Stands in for the model when MODEL is "fake": local work and tests, with no network and no cost.
 * It knows only the sample papers, by their SHA-256. On every other paper it can read nothing.
 */
import samples from "../seed/samples.json"
import { sha256 } from "./auth"
import type { z } from "zod"
import type { Model, ModelRequest } from "./model"
import { numbered, readTalk } from "./prompts"
import { SAMPLES } from "./samples"

type Known = { status: string; source: string | null }
type Paper = Record<string, Known | Record<string, Known>[]>

const papers = Object.fromEntries(
  Object.entries(samples.files).map(([name, f]) => [
    name,
    f.readings as unknown as Paper,
  ])
)
const answers = samples.answers as Record<string, Record<string, object>>
const tests: { files: object }[] = samples.workflows.flatMap(
  (w): { files: object }[] => w.tests
)

export const fakeModel: Model = {
  async complete(r) {
    const [kind, ...rest] = r.tag.split(":")
    const file = r.images[0] && SAMPLES.get(await sha256(r.images[0].bytes))
    const answer = {
      sort: () => sort(r, file),
      read: () => read(r, file),
      match: () => match(r, rest[0]!, rest[1]!),
      ask: () =>
        (file && answers[file]?.[rest[0]!]) ?? {
          evidence: "",
          reason: "This paper is not a sample.",
          answer: "not_sure",
        },
      chat: () => talk(r.prompt),
      look: () => look(r),
      // Empty, so that the words written by code are used
      explain: () => ({ summary: "", suggestion: "" }),
    }[kind!]
    if (!answer) throw new Error(`The fake model has no answer for ${r.tag}.`)
    return { text: JSON.stringify(await answer()), finish: "stop" }
  },
}

/** The amounts of the sample receipts, in the order of the pictures. Other papers show none. */
async function look({ images }: ModelRequest) {
  const amounts = samples.receipts.amounts as Record<string, object[]>
  const papers = await Promise.all(
    images.map(async (image, i) => ({
      paper: i + 1,
      amounts: amounts[SAMPLES.get(await sha256(image.bytes)) ?? ""] ?? [],
    }))
  )
  return { papers }
}

type Schema = z.core.JSONSchema.BaseSchema
const part = (schema: object | undefined, key: string) =>
  (schema as Schema | undefined)?.properties?.[key] as Schema | undefined

function sort({ schema }: ModelRequest, file?: string) {
  const kind = tests
    .map((t) => (t.files as Record<string, string>)[file ?? ""])
    .find(Boolean)
  const known = kind && part(schema, "class")?.enum?.includes(kind)
  return { cues: [], class: known ? kind : "not_sure" }
}

/** Fills in the fields that the request asks for. */
function read({ schema }: ModelRequest, file?: string) {
  const paper: Paper = (file && papers[file]) || {}
  const cell = (known?: Known) => ({
    status: known?.status ?? "unreadable",
    value: known?.source ?? null,
  })
  const fields = Object.keys(part(schema, "fields")?.properties ?? {})
  const tables = Object.entries(part(schema, "tables")?.properties ?? {})
  const rowsOf = (name: string) =>
    Array.isArray(paper[name]) ? paper[name] : []
  return {
    fields: Object.fromEntries(
      fields.map((name) => [name, cell(paper[name] as Known | undefined)])
    ),
    tables: Object.fromEntries(
      tables.map(([name, table]) => [
        name,
        {
          rows: rowsOf(name).map((row) =>
            Object.fromEntries(
              Object.keys(
                (part(table as Schema, "rows")?.items as Schema | undefined)
                  ?.properties ?? {}
              ).map((col) => [col, cell(row[col])])
            )
          ),
          doubt: name in paper ? "" : "Practice mode does not know this paper.",
          status: !(name in paper)
            ? "unreadable"
            : rowsOf(name).length
              ? "found"
              : "missing",
        },
      ])
    ),
  }
}

/** Answers only when both lists are exactly those of the sample papers. */
function match({ prompt }: ModelRequest, from: string, to: string) {
  const list = (table: string) => {
    const rows = Object.values(papers).find((p) => table in p)?.[table] as
      Record<string, Known>[] | undefined
    return numbered((rows ?? []).map((row) => row.item?.source ?? ""))
  }
  const known = samples.matches.find((m) => m.from === from && m.to === to)
  if (
    !known ||
    !prompt.endsWith(`List A:\n${list(from)}\n\nList B:\n${list(to)}`)
  )
    return { matches: [] }
  return {
    matches: known.pairs.map((p) => ({
      from: p.from + 1,
      to: p.to.map((n) => n + 1),
      sure: p.sure,
    })),
  }
}

// ---------------------------------------------------------------- the scripted chat
const COMMON = new Set(
  "a an and any are at be by for has have if in is it of on or than that the then there to with was were should must can".split(
    " "
  )
)
const wordsOf = (text: string) =>
  new Set(
    (
      text
        .toLowerCase()
        .replace(/(\d),(?=\d)/g, "$1")
        .match(/[a-z]+|\d+/g) ?? []
    ).filter((w) => !COMMON.has(w))
  )
const numbersOf = (words: Set<string>) =>
  [...words]
    .filter((w) => /\d/.test(w))
    .sort()
    .join()

/** 1 when both use the same words, 0 when they share none or name different numbers. */
function closeness(a: string, b: string) {
  const [x, y] = [wordsOf(a), wordsOf(b)]
  if (numbersOf(x) !== numbersOf(y)) return 0
  return (2 * [...x].filter((w) => y.has(w)).length) / (x.size + y.size || 1)
}

function talk(prompt: string) {
  const last =
    readTalk(prompt).findLast((m) => m.role === "user")?.content ?? ""
  const rules = samples.workflows.map((w) => w.definition)
  const [best] = rules
    .map((draft) => ({ draft, score: closeness(last, draft.sentence) }))
    .sort((a, b) => b.score - a.score)
  if (best && best.score >= 0.6)
    return {
      kind: "draft",
      message: `Practice mode: this is the sample rule “${best.draft.name}”.`,
      draft: best.draft,
    }
  return { kind: "question", message: question(last, rules), draft: null }
}
function question(text: string, rules: { sentence: string }[]) {
  if (/\b(high|much|large|big|expensive|low|small)\b/i.test(text))
    return "What is the exact amount you accept?"
  if (/\b(old|recent|late|soon|early|on time)\b/i.test(text))
    return "How many days do you allow?"
  return `Practice mode knows only four rules. Which one do you want to try?\n${rules.map((r) => `- ${r.sentence}`).join("\n")}`
}
