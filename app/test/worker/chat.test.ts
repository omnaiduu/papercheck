import { describe, expect, it } from "vitest"
import { examples, explain } from "../../shared/explain"
import { validateDefinition } from "../../shared/validate"
import { chat } from "../../worker/chat"
import { formDef, Raw, scripted } from "./helpers"

const say = (content: string) => [{ role: "user" as const, content }]
const drafted = (draft: unknown) => ({
  kind: "draft",
  message: "Here is the rule.",
  draft,
})
const broken = {
  ...formDef(),
  formula: { looks_forged: { field: "form.signed" } },
}
const nothing = { draft: null, explanation: [], examples: [] }

describe("chat", () => {
  it("asks a question about a vague rule and drafts nothing", async () => {
    const model = scripted({
      chat: () => ({
        kind: "question",
        message: "What is the highest total you accept?",
        draft: null,
      }),
    })
    const r = await chat(model, say("The total must not be too high"))
    expect(r).toMatchObject(nothing)
    expect(r.message).toContain("What is the highest total you accept?")
    expect(model.calls[0].prompt).toContain("The total must not be too high")
    expect(model.calls[0].images).toEqual([])
  })
  it("shows no draft while it still has a question", async () => {
    const model = scripted({
      chat: () => ({
        kind: "question",
        message: "How much?",
        draft: formDef(),
      }),
    })
    expect(await chat(model, say("Not too high"))).toMatchObject(nothing)
  })
  it("returns a valid draft with an explanation and examples made by code", async () => {
    const model = scripted({ chat: () => drafted(formDef()) })
    const r = await chat(model, say(formDef().sentence))
    const checked = validateDefinition(formDef())
    if (!checked.ok) throw new Error(checked.errors.join())
    expect(model.calls).toHaveLength(1)
    expect(r.draft).toEqual(checked.definition)
    expect(r.explanation).toEqual(explain(checked.definition))
    expect(r.explanation.length).toBeGreaterThan(0)
    expect(r.examples).toEqual(examples(checked.definition))
    expect(r.examples.length).toBeGreaterThanOrEqual(2)
  })
  it("sends the errors back once and takes the repaired draft", async () => {
    const model = scripted({
      chat: (_, n) => drafted(n === 0 ? broken : formDef()),
    })
    const r = await chat(model, say(formDef().sentence))
    expect(model.calls).toHaveLength(2)
    const checked = validateDefinition(broken)
    if (checked.ok) throw new Error("the broken rule must not be valid")
    expect(checked.errors.some((e) => model.calls[1].prompt.includes(e))).toBe(
      true
    )
    expect(r.draft).toMatchObject({ name: "Form check" })
  })
  it.each([
    ["an unknown operation", drafted(broken)],
    ["a field that is not there", drafted(formDef({ fields: [] }))],
    ["no JSON", new Raw("Sure!")],
    ["an answer cut off", new Raw(drafted(formDef()), "length")],
  ])(
    "never returns an invalid draft, and repairs only once: %s",
    async (_, answer) => {
      const model = scripted({ chat: () => answer })
      const r = await chat(model, say(formDef().sentence))
      expect(model.calls).toHaveLength(2)
      expect(r).toMatchObject(nothing)
      expect(r.message).toMatch(/\S/)
    }
  )
  it("says plainly what it cannot check yet", async () => {
    const model = scripted({
      chat: () => ({
        kind: "cannot",
        message: "Comparing a signature with a bank record.",
        draft: null,
      }),
    })
    const r = await chat(
      model,
      say("The signature must match the bank's records")
    )
    expect(r).toMatchObject(nothing)
    expect(r.message).toMatch(/can(no|')t check this yet/i)
  })
  it("sends the whole talk and the current rule when changing a workflow", async () => {
    const model = scripted({ chat: () => drafted(formDef()) })
    await chat(
      model,
      [
        ...say("Limit the total"),
        { role: "assistant", content: "To how much?" },
        ...say("Make it 100"),
      ],
      formDef({ sentence: "The old wording of the rule." })
    )
    for (const s of [
      "Limit the total",
      "To how much?",
      "Make it 100",
      "The old wording of the rule.",
    ])
      expect(model.calls[0].prompt).toContain(s)
  })
})
