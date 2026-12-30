/**
 * The model is asked through the AI SDK. What leaves must be what the direct call sent, plus
 * "do not log": papers must never be kept by AI Gateway.
 */
import { describe, expect, it } from "vitest"
import { explainRun } from "../../worker/explain-run"
import {
  cloudflareModel,
  ModelError,
  type Model,
  type ModelRequest,
} from "../../worker/model"
import {
  answerAsk,
  matchRows,
  readPage,
  sortDocuments,
} from "../../worker/reader"
import { chat } from "../../worker/chat"
import { billDef, formDef, image } from "./helpers"

interface Options {
  gateway?: { collectLog?: boolean; skipCache?: boolean; retries?: object }
  signal?: AbortSignal
}
/** Stands in for env.AI. */
function binding(answer: (input: unknown) => unknown) {
  const sent: { model: string; input: unknown; options: Options }[] = []
  const run = async (model: string, input: unknown, options: Options) => {
    sent.push({ model, input, options })
    return answer(input)
  }
  return { sent, ai: { run } as unknown as Ai }
}
const said = (content: unknown, finish = "stop") => ({
  choices: [{ message: { content }, finish_reason: finish }],
  usage: { prompt_tokens: 1500, completion_tokens: 200 },
})

/** The body as the app built it before the SDK. */
const direct = ({ prompt, images, schema, maxTokens }: ModelRequest) => ({
  messages: [
    {
      role: "user",
      content: [
        ...images.map((i) => ({
          type: "image_url",
          image_url: {
            url: `data:${i.mime};base64,${Buffer.from(i.bytes).toString("base64")}`,
          },
        })),
        { type: "text", text: prompt },
      ],
    },
  ],
  max_tokens: maxTokens,
  temperature: 0,
  chat_template_kwargs: { enable_thinking: false },
  response_format: {
    type: "json_schema",
    json_schema: { name: "answer", schema },
  },
})

const jobs: [string, (m: Model) => Promise<unknown>][] = [
  ["chat", (m) => chat(m, [{ role: "user", content: "Total at most 100" }])],
  [
    "read a form",
    (m) =>
      readPage(m, formDef(), { document: "form", page: 1, image: image() }),
  ],
  [
    "read a table",
    (m) =>
      readPage(m, billDef(), { document: "bill", page: 1, image: image() }),
  ],
  ["sort", (m) => sortDocuments(m, formDef().documents, [[image()]])],
  [
    "match",
    (m) =>
      matchRows(m, { from: "a", to: "b", fromNames: ["x"], toNames: ["y"] }),
  ],
  [
    "ask with two pictures",
    (m) =>
      answerAsk(m, { id: "q", documents: ["form"], question: "Is it whole?" }, [
        image(1),
        image(2),
      ]),
  ],
  [
    "explain",
    (m) =>
      explainRun(m, "rule", {
        definition: formDef(),
        readings: null,
        evaluation: null,
        today: "2026-12-30",
        error: null,
      } as never),
  ],
]

describe("what is sent to Workers AI", () => {
  it.each(jobs)("%s: the same body, never logged", async (_, job) => {
    const b = binding(() => said("{}"))
    const asked: ModelRequest[] = []
    const model = cloudflareModel(b.ai)
    await job({
      complete: (r) => (asked.push(r), model.complete(r)),
    })
    expect(b.sent.length).toBeGreaterThan(0)
    for (const [i, { model, input, options }] of b.sent.entries()) {
      expect(model).toBe("@cf/qwen/qwen3.8-27b")
      expect(input).toEqual(direct(asked[i]))
      // As text, because the order of the keys is the order in which the model writes
      expect(
        JSON.stringify(
          (input as ReturnType<typeof direct>).response_format.json_schema
            .schema
        )
      ).toBe(JSON.stringify(asked[i].schema))
      expect(options.gateway).toMatchObject({
        collectLog: false,
        skipCache: true,
        retries: { maxAttempts: 1 },
      })
      expect(options.signal).toBeInstanceOf(AbortSignal)
    }
  })
})

const request: ModelRequest = {
  prompt: "SECRET words of a paper",
  images: [image()],
  schema: { type: "object" },
  maxTokens: 100,
  tag: "read:form",
}
const answering = (answer: () => unknown, ms?: number) => {
  const b = binding(answer)
  return { b, result: cloudflareModel(b.ai, ms).complete(request) }
}
const failing = async (answer: () => unknown, ms?: number) => {
  const { b, result } = answering(answer, ms)
  const error = await result.then(
    () => null,
    (e: unknown) => e as ModelError
  )
  expect(error).toBeInstanceOf(ModelError)
  return { error: error!, calls: b.sent.length }
}

describe("what comes back", () => {
  it.each([
    ['{"a":"1"}', "stop"],
    ['{"a":"1', "stop"],
    ['{"a":"1', "length"],
    ["I cannot help with that.", "stop"],
    ["", "stop"],
  ])("passes the answer %j (%s) on as it is", async (text, finish) => {
    expect(await answering(() => said(text, finish)).result).toEqual({
      text,
      finish,
      usage: { input: 1500, output: 200 },
    })
  })
  it("turns an answer that is already an object into text", async () => {
    expect((await answering(() => said({ a: "1" })).result).text).toBe(
      '{"a":"1"}'
    )
  })
  it("understands the old shape of an answer", async () => {
    expect(await answering(() => ({ response: "{}" })).result).toEqual({
      text: "{}",
      finish: "stop",
      usage: undefined,
    })
  })
  it("says an answer without content failed, and keeps what it cost", async () => {
    const { error } = await failing(() => said(null))
    expect(error).toMatchObject({
      code: "failed",
      usage: { input: 1500, output: 200 },
    })
    expect((await failing(() => ({}))).error.code).toBe("failed")
  })
  it.each([
    [
      "4006: you have used up your daily free allocation of 10,000 neurons",
      "daily_limit",
    ],
    ["3040: Capacity temporarily exceeded", "busy"],
    ["3007: Request timed out", "timeout"],
    ["5007: No such model", "failed"],
  ])("asks only once after a fault: %s", async (message, code) => {
    const { error, calls } = await failing(() => {
      throw new Error(message)
    })
    expect([error.code, calls]).toEqual([code, 1])
  })
  it("knows a time-out by the name of the fault", async () => {
    const { error } = await failing(() => {
      throw new DOMException("stopped", "TimeoutError")
    })
    expect(error.code).toBe("timeout")
  })
  it("gives up on a binding that ignores the stop signal", async () => {
    const { error } = await failing(() => new Promise(() => {}), 20)
    expect(error.code).toBe("timeout")
  })
  it("keeps the paper out of the error, which may be logged", async () => {
    for (const answer of [
      () => said(null),
      () => {
        throw new Error("3040: Capacity temporarily exceeded")
      },
    ]) {
      const { error } = await failing(answer)
      const logged = JSON.stringify([
        error,
        error.cause,
        (error.cause as Error | undefined)?.message,
      ])
      expect(logged).not.toContain("SECRET")
      expect(logged).not.toContain("iVBOR")
    }
  })
})

const TEXT = { type: "string" }
const oneOf = (...values: string[]) => ({ type: "string", enum: values })
const object = (properties: Record<string, unknown>) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
})
const listOf = (items: unknown) => ({ type: "array", items })
const CELL = object({
  status: oneOf("found", "missing", "unreadable", "ambiguous"),
  value: { type: ["string", "null"] },
})
const INTEGER = { type: "integer" }
const SCHEMAS: Record<string, unknown> = {
  "read a form": object({
    // Changed on 30 December 2026: no "tables" when there are none. The real model wrote blanks after it without end
    fields: object({ "form.signed": CELL, "form.total": CELL }),
  }),
  "read a table": object({
    fields: object({}),
    tables: object({
      "bill.items": object({
        rows: listOf(object({ item: CELL, qty: CELL })),
        doubt: TEXT,
        status: oneOf("found", "missing", "unreadable"),
      }),
    }),
  }),
  sort: object({
    cues: { ...listOf(TEXT), maxItems: 3 },
    class: oneOf("form", "not_sure"),
  }),
  match: object({
    matches: listOf(
      object({ from: INTEGER, to: listOf(INTEGER), sure: { type: "boolean" } })
    ),
  }),
  "ask with two pictures": object({
    evidence: TEXT,
    reason: TEXT,
    answer: oneOf("yes", "no", "not_sure"),
  }),
  explain: object({ summary: TEXT, suggestion: TEXT }),
}
// The schema of the chat is in chat-schema.test.ts
it.each(jobs.filter(([name]) => name in SCHEMAS))(
  "%s: the schema is the one from before, in this order",
  async (name, job) => {
    let sent: object | undefined
    await job({
      complete: async (r) => ((sent = r.schema), { text: "", finish: "stop" }),
    })
    expect(JSON.stringify(sent, null, 1)).toBe(
      JSON.stringify(SCHEMAS[name], null, 1)
    )
  }
)
