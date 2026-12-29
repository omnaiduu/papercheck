/** Every saved sample paper, from its known printed text through the reader and the engine to the answer. */
import { expect, test } from "vitest"
import seed from "../../seed/samples.json"
import { asksNeeded, matchesNeeded } from "@shared/derive"
import type { AskAnswer, Verdict, WorkflowDefinition } from "@shared/types"
import { validateDefinition } from "@shared/validate"
import { evaluate } from "@shared/engine"
import { mergePages, type PageReading } from "../../worker/reader"

type Known = { status: string; source: string | null }
const printed = seed.files as unknown as Record<string, { readings: Record<string, Known | Record<string, Known>[]> }>
const answers = seed.answers as unknown as Record<string, Record<string, Omit<AskAnswer, "id">>>
const cell = (c: Known) => ({ status: c.status, value: c.source })

/** What the model would answer for this page. */
const pageOf = (file: string, document: string): PageReading => {
  const all = Object.entries(printed[file]!.readings)
  return {
    document,
    page: 1,
    answer: {
      fields: Object.fromEntries(all.flatMap(([k, v]) => (Array.isArray(v) ? [] : [[k, cell(v)]]))),
      tables: Object.fromEntries(
        all.flatMap(([k, v]) =>
          Array.isArray(v) ? [[k, { rows: v.map((r) => Object.fromEntries(Object.entries(r).map(([c, x]) => [c, cell(x)]))), doubt: "", status: v.length ? "found" : "missing" }]] : []
        )
      ),
    },
  } as PageReading
}

const cases = seed.workflows.flatMap((w) =>
  w.tests.map((t) => ({ ...t, name: `${w.definition.name}: ${t.name}`, definition: w.definition as unknown as WorkflowDefinition }))
)
test.each(cases.map((c) => [c.name, c] as const))("%s", (_name, { definition, files, expected }) => {
  expect(validateDefinition(definition)).toMatchObject({ ok: true })
  const given = Object.entries(files as Record<string, string>)
  const got = evaluate(definition, {
    readings: mergePages(definition, given.map(([file, document]) => pageOf(file, document))),
    matches: matchesNeeded(definition).map(({ from, to }) => ({
      from,
      to,
      pairs: seed.matches.find((m) => m.from === from && m.to === to)!.pairs,
    })),
    answers: asksNeeded(definition).map(({ id }) => ({ id, ...answers[given[0]![0]]![id]! })),
    today: "2026-12-29",
  })
  expect(got.verdict).toBe(expected as Verdict)
})
