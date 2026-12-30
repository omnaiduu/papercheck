/** One check at a time is added to a rule, and what happens when the model writes something that cannot be used. */
import { describe, expect, it } from "vitest"
import { readUIMessageStream, simulateReadableStream } from "ai"
import { MockLanguageModelV4 } from "ai/test"
import type { RuleChatMessage, Tried } from "../../shared/chat-types"
import type { WorkflowDefinition } from "../../shared/types"
import { validateDefinition } from "../../shared/validate"
import { converse } from "../../worker/agent"
import { asWritten } from "../../worker/checks"
import { AGENT } from "../../worker/prompts"
import { formDef } from "./helpers"
import refused from "./refused-rules.json"

type Step = { words?: string; calls?: [tool: string, input: unknown][] }
const limit = { le: [{ field: "form.total" }, { const: 100 }] }
const signed = { is_true: { field: "form.signed" } }
const present = formDef({
  sentence: "The total is at most 100.",
  formula: limit as never,
})

/** A turn without papers. The last step repeats, as a model at temperature 0 does. An input that is text is sent as it is. */
async function turn(
  steps: Step[],
  current: WorkflowDefinition | undefined = present,
  said = "Yes, add it"
) {
  let n = 0
  const held: WorkflowDefinition[] = []
  const model = new MockLanguageModelV4({
    doStream: async ({ toolChoice }) => {
      const step = steps[Math.min(n++, steps.length - 1)]!
      const calls = toolChoice?.type === "none" ? [] : (step.calls ?? [])
      return {
        stream: simulateReadableStream({
          chunks: [
            ...(step.words
              ? [
                  { type: "text-start" as const, id: "t" },
                  { type: "text-delta" as const, id: "t", delta: step.words },
                  { type: "text-end" as const, id: "t" },
                ]
              : []),
            ...calls.map(([toolName, input], i) => ({
              type: "tool-call" as const,
              toolCallId: `c${n}_${i}`,
              toolName,
              input: typeof input === "string" ? input : JSON.stringify(input),
            })),
            {
              type: "finish" as const,
              finishReason: {
                unified: calls.length
                  ? ("tool-calls" as const)
                  : ("stop" as const),
                raw: undefined,
              },
              usage: {
                inputTokens: {
                  total: 0,
                  noCache: 0,
                  cacheRead: 0,
                  cacheWrite: 0,
                },
                outputTokens: { total: 0, text: 0, reasoning: 0 },
              },
            },
          ],
        }),
      }
    },
  })
  const stream = await converse({
    model,
    reader: { complete: () => Promise.reject(new Error("not used")) },
    desk: {
      papers: [],
      image: () => Promise.reject(new Error("not used")),
      memory: () => ({}),
      keep: async () => {},
      join: async () => {},
    },
    messages: [{ role: "user", content: said }],
    current,
    added: [],
    leftOut: 0,
    others: [],
    guest: false,
    today: "2026-12-30",
    secret: "secret",
    mark: async () => {},
    hold: async (_, definition) => void held.push(definition),
    onError: String,
  })
  let message: RuleChatMessage | undefined
  for await (const m of readUIMessageStream<RuleChatMessage>({ stream }))
    message = m
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const tools = message!.parts.filter((p) =>
    p.type.startsWith("tool-")
  ) as any[]
  /* eslint-enable @typescript-eslint/no-explicit-any */
  return {
    model,
    held,
    tools,
    words: message!.parts
      .flatMap((p) => (p.type === "text" ? [p.text] : []))
      .join("\n"),
    rule: tools.findLast((t) => t.output?.definition)?.output as
      Tried | undefined,
  }
}
const add = (check: unknown, more: object = {}): Step => ({
  calls: [
    [
      "add_check",
      {
        sentence: "The total is at most 100 and the form is signed.",
        fields: [],
        check,
        ...more,
      },
    ],
  ],
})
const done: Step = { words: "Added." }

describe("one check at a time", () => {
  it("joins the new check to the rule, and leaves everything else as it was", async () => {
    const { rule, words } = await turn([add(signed), done])
    expect(rule!.definition).toEqual({
      ...present,
      sentence: "The total is at most 100 and the form is signed.",
      formula: { and: [limit, signed] },
    })
    expect(words).toBe("Added.")
  })

  it("brings its own fields, and new columns of a table that is there", async () => {
    const column = (name: string) => ({
      name,
      type: "money",
      description: name,
    })
    const table = {
      name: "form.items",
      type: "table",
      description: "Items",
      columns: [column("amount")],
    }
    const sum = (col: string) => ({
      le: [{ sum: { table: "form.items", col } }, { const: 100 }],
    })
    const first = await turn([add(sum("amount"), { fields: [table] }), done])
    expect(first.rule!.definition.fields).toEqual([...present.fields, table])
    const { rule } = await turn(
      [
        add(sum("fee"), {
          fields: [
            { ...table, description: "Other words", columns: [column("fee")] },
          ],
        }),
        done,
      ],
      first.rule!.definition
    )
    expect(rule!.definition.fields.at(-1)).toEqual({
      ...table,
      columns: [column("amount"), column("fee")],
    })
  })

  it("does not let a new field change what an old check reads", async () => {
    const total = { name: "form.total", description: "Amount before tax" }
    const same = await turn([
      add(signed, { fields: [{ ...total, type: "money" }] }),
      done,
    ])
    expect(same.rule!.definition.fields).toEqual(present.fields)
    const { tools, rule } = await turn([
      add(signed, { fields: [{ ...total, type: "text" }] }),
      done,
    ])
    expect(tools[0].output.errors[0]).toContain("form.total")
    expect(rule).toBeUndefined()
  })

  it("replaces a check, takes one out, and never the last", async () => {
    const both = { ...present, formula: { and: [limit, signed] } } as never
    const less = { le: [{ field: "form.total" }, { const: 50 }] }
    const other = await turn(
      [add(less, { instead_of: 1 }), done],
      both,
      "At most 50"
    )
    expect(other.rule!.definition.formula).toEqual({ and: [signed, less] })
    const remove = (number: number): Step => ({
      calls: [["remove_check", { number, sentence: "Signed." }]],
    })
    const one = await turn([remove(1), done], both)
    expect(one.rule!.definition).toMatchObject({
      sentence: "Signed.",
      formula: signed,
    })
    expect((await turn([remove(1), done])).rule).toBeUndefined()
    expect((await turn([remove(7), done], both)).rule).toBeUndefined()
  })

  it("holds a new check to all that a whole rule is held to", async () => {
    const wrong = await turn([
      add({ is_true: { field: "form.nothing" } }),
      done,
    ])
    expect(wrong.tools[0].output.errors[0]).toContain("form.nothing")
    const twice = await turn([add(limit), done])
    expect(twice.tools[0].output.errors[0]).toContain("already")
    const none = await turn([add(signed), done], undefined as never)
    expect(none.rule).toBeDefined()
  })

  it("tells the model the checks by number", async () => {
    const { model } = await turn([add(signed), done])
    const [before, after] = model.doStreamCalls.map((c) =>
      JSON.stringify(c.prompt)
    )
    expect(before).toContain("1. ")
    expect(after).toContain("2. ")
  })

  it("gives every input a type of its own, which some servers need to read it as JSON", async () => {
    const { model } = await turn([done])
    for (const t of model.doStreamCalls[0]!.tools!)
      if (t.type === "function")
        for (const [name, s] of Object.entries(t.inputSchema.properties ?? {}))
          expect(s, `${t.name}.${name}`).toHaveProperty("type")
  })
})

describe("a change that cannot be used", () => {
  const broken = add('{"and":[{"or":[{"is_true":{"field":"form.signed"}}')

  it("goes back to the model with the place of the fault", async () => {
    const { tools, rule, model, words } = await turn([
      add('{"is_true":{"field":"form.signed"'.replace("signed", 'signed" x')),
      add(signed),
      done,
    ])
    expect(tools[0].output.errors[0]).toMatch(/check.*form\.signed/s)
    expect(rule!.definition.formula).toEqual({ and: [limit, signed] })
    expect(words).toBe("Added.")
    // The same words in give the same words out: the second try is made less sure of itself
    expect(model.doStreamCalls.map((c) => c.temperature)).toEqual([0, 0.7, 0])
  })

  it("is not tried for ever, and the person is told that the rule is the old one", async () => {
    const { model, tools, words, rule } = await turn([broken])
    expect(tools).toHaveLength(3)
    expect(model.doStreamCalls).toHaveLength(4)
    expect(model.doStreamCalls[3]!.toolChoice).toEqual({ type: "none" })
    expect(rule).toBeUndefined()
    expect(words).toContain("The rule has not changed")
  })

  it("is told by code, whatever the model says", async () => {
    const { words } = await turn([broken, done])
    expect(words).toMatch(/Added\.\nThe rule has not changed/)
    const first = await turn(
      [{ calls: [["propose_rule", { name: "x" }]] }, done],
      null as never
    )
    expect(first.words).toContain("There is no rule yet")
  })

  it.each([
    ["later", [broken, { calls: [["save_rule", { name: "Forms" }]] }, done]],
    [
      "together",
      [{ calls: [...broken.calls!, ["save_rule", { name: "Forms" }]] }, done],
    ],
  ] as [string, Step[]][])(
    "brings no save card for the old rule (%s)",
    async (_, steps) => {
      const { held, tools } = await turn(steps, present, "yes, save it")
      expect(held).toEqual([])
      expect(tools.at(-1).state).toBe("output-denied")
    }
  )

  it("does not stop a save after the change went in", async () => {
    const { held } = await turn([
      broken,
      add(signed),
      { calls: [["save_rule", { name: "Forms" }]] },
    ])
    expect(held[0]!.formula).toEqual({ and: [limit, signed] })
  })

  it("is read all the same when only the brackets around it are wrong", async () => {
    const whole = JSON.stringify(add(signed).calls![0]![1])
    const { rule } = await turn([
      { calls: [["add_check", whole.slice(0, -1)]] },
      done,
    ])
    expect(rule!.definition.formula).toEqual({ and: [limit, signed] })
  })
})

describe("brackets that were lost", () => {
  const A = '{"is_true":{"field":"a.b"}}'
  const formula = (text: string) => {
    const out = asWritten({ formula: text })
    return "errors" in out
      ? null
      : (out.written as { formula: unknown }).formula
  }
  it("are not guessed when a condition could then count for less", () => {
    // The third condition stood beside the "or", or in it. Nobody can tell
    expect(formula(`{"and":[{"or":[${A},${A}],${A}]}`)).toBeNull()
    expect(formula(`{"and":[{"or":[${A},${A},${A}]}`)).toBeNull()
    expect(formula(`{"and":[{"if":[${A},{"and":[${A},${A}]}]}`)).toBeNull()
    expect(formula(`{"not":{"and":[${A},${A}]`)).toBeNull()
  })
  it("are put back when there is one way to read it", () => {
    const a = JSON.parse(A) as unknown
    expect(formula(`{"and":[{"if":[${A},${A}],{"if":[${A},${A}]}]}`)).toEqual({
      and: [{ if: [a, a] }, { if: [a, a] }],
    })
    expect(formula(`{"and":[${A},${A}`)).toEqual({ and: [a, a] })
  })
})

describe("the rules that the real model wrote and the app refused", () => {
  // Each formula as it was written, now that the parts are sent on their own. The same rule again is left out
  const answers = (refused as unknown[]).map((parts) => {
    const out = asWritten(parts)
    if ("errors" in out) return out.errors
    const checked = validateDefinition(out.written)
    return checked.ok ? null : checked.errors
  })
  it("are good now, or get an answer that says what is wrong and where", () => {
    // The other six: an "else" that does not exist, an "or" that nobody can be sure of, a field that is not
    // listed, and "allow" inside the list, three times
    expect(answers.filter((a) => a === null)).toHaveLength(19)
    for (const error of answers.flatMap((a) => a ?? [])) {
      expect(error).not.toMatch(/undefined|Invalid input/)
      expect(error.length).toBeGreaterThan(30)
    }
  })
})

describe("the examples in the instructions", () => {
  const example = (after: string) =>
    JSON.parse(AGENT.split(after)[1]!.split("\n")[0]!) as Record<
      string,
      unknown
    >
  it("are a rule and checks that the app takes", async () => {
    const rule = example("EXAMPLE of propose_rule\n")
    const first = example('EXAMPLE of add_check, after "yes, add it"\n')
    const second = example("a second add_check for the other case: ")
    const { rule: made } = await turn(
      [
        { calls: [["propose_rule", rule]] },
        {
          calls: [
            ["add_check", first],
            ["add_check", { ...first, fields: [], check: second }],
          ],
        },
        done,
      ],
      null as never,
      "at most 500"
    )
    expect(made!.definition.formula).toEqual({
      and: [rule.formula, first.check, second],
    })
  })
})

describe("what the instructions ask for", () => {
  it("one clear question, no save on an unclear yes, and no check without a yes", () => {
    expect(AGENT).toContain("Never ask about a check and about saving together")
    expect(AGENT).toContain("do not save yet: name the check and ask once more")
    expect(AGENT).not.toContain("Here do not ask")
  })
})
