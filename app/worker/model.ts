/** The only place that talks to a model. */
import { createAI } from "agents/models/ai-sdk"
import {
  generateText,
  jsonSchema,
  NoObjectGeneratedError,
  Output,
  type LanguageModelMiddleware,
  wrapLanguageModel,
} from "ai"
import { z } from "zod"
import { fakeChatModel } from "./fake-chat"
import { fakeModel } from "./fake-model"

export type Image = { mime: string; bytes: Uint8Array }
export type ModelRequest = {
  prompt: string
  images: Image[]
  schema: object
  maxTokens: number
  /** What the request is for, such as "read:form". Used by the fake model and by tests. */
  tag: string
}
/** Tokens, as the service counted them. */
export interface Usage {
  input: number
  output: number
}
export interface Model {
  complete(
    r: ModelRequest
  ): Promise<{ text: string; finish: string; usage?: Usage }>
}

export type ModelErrorCode = "daily_limit" | "busy" | "timeout" | "failed"
/** The message is plain and safe to show to people. The original error is in `cause`. */
export class ModelError extends Error {
  readonly code: ModelErrorCode
  /** A call can fail after it was paid for. */
  readonly usage: Usage | undefined
  constructor(code: ModelErrorCode, cause?: unknown) {
    super(MESSAGES[code], { cause })
    this.name = "ModelError"
    this.code = code
    this.usage = usageOf(cause)
  }
}
const MESSAGES: Record<ModelErrorCode, string> = {
  daily_limit:
    "The free daily limit of the AI model is used up. It starts again at midnight UTC.",
  busy: "The AI model is busy right now. Try again in a moment.",
  timeout: "The AI model took too long to answer.",
  failed: "The AI model could not answer.",
}

let testModel: Model | null = null
export function setModelForTests(model: Model | null) {
  testModel = model
}
type ChatModel = Parameters<typeof wrapLanguageModel>[0]["model"]
export type { ChatModel, LanguageModelMiddleware }
let testChatModel: ChatModel | null = null
export function setChatModelForTests(model: ChatModel | null) {
  testChatModel = model
}
/** The model of the conversation: it streams and calls tools. `affinity` keeps a conversation where its cache is. */
export function chatModelFor(env: Env, affinity: string): ChatModel {
  if (testChatModel) return testChatModel
  return env.MODEL === "fake"
    ? fakeChatModel
    : cloudflareChatModel(env.AI, affinity)
}

export function modelFor(env: Env): Model {
  if (testModel) return testModel
  return env.MODEL === "fake" ? fakeModel : cloudflareModel(env.AI)
}

// ---------------------------------------------------------------- Cloudflare Workers AI, through the AI SDK
const MODEL_NAME = "@cf/qwen/qwen3.8-27b"
const TIMEOUT_MS = 120_000
/** The connector sends every call through AI Gateway, which keeps prompts and answers unless told not to. Papers must not be kept. */
const GATEWAY = {
  collectLog: false,
  skipCache: true,
  retries: { maxAttempts: 1 },
} as const

type Run = (model: string, input: object, options: object) => Promise<unknown>
type Input = { messages: { content: unknown }[] }

/** A message of text alone is written by the connector as a string. It is sent as the list of one part it always was. */
const asBefore = (input: Input) => ({
  ...input,
  messages: input.messages.map((m) =>
    typeof m.content === "string"
      ? { ...m, content: [{ type: "text", text: m.content }] }
      : m
  ),
})

/** Buffer encodes in native code and does not copy the image first. The SDK passes a string on as it is. */
const base64 = ({ bytes }: Image) =>
  Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString(
    "base64"
  )

/** The same model and the same gateway options, with its answer streamed as it comes. */
export function cloudflareChatModel(ai: Ai, affinity: string): ChatModel {
  const binding = {
    run: (model: string, input: object, options: object) =>
      (ai.run as unknown as Run).call(ai, model, input, options),
  }
  return createAI({ binding: binding as unknown as Ai, ...GATEWAY })(
    MODEL_NAME,
    {
      chatTemplateKwargs: { enable_thinking: false },
      sessionAffinity: affinity,
    }
  )
}

export function cloudflareModel(ai: Ai, timeoutMs = TIMEOUT_MS): Model {
  return {
    async complete({ prompt, images, schema, maxTokens }) {
      const signal = AbortSignal.timeout(timeoutMs)
      // The race also ends the wait when the binding does not listen to the signal
      const late = new Promise<never>((_, reject) =>
        signal.addEventListener(
          "abort",
          () => reject(new ModelError("timeout")),
          { once: true }
        )
      )
      /** What the binding itself answered or threw */
      let got: unknown
      let fault: unknown
      // Stands between the connector and env.AI, which then works and fails as it did without the SDK
      const binding = {
        async run(
          model: string,
          input: Input,
          options: { gateway: object; signal?: AbortSignal }
        ) {
          try {
            // The generated types do not list this model yet
            got = await (ai.run as unknown as Run).call(
              ai,
              model,
              asBefore(input),
              { gateway: options.gateway, signal: options.signal }
            )
          } catch (error) {
            fault = error
            throw error
          }
          return Response.json(got ?? {})
        },
      }
      const provider = createAI({
        binding: binding as unknown as Ai,
        ...GATEWAY,
      })
      const ask = generateText({
        model: provider(MODEL_NAME, {
          chatTemplateKwargs: { enable_thinking: false },
        }),
        output: Output.object({ name: "answer", schema: jsonSchema(schema) }),
        messages: [
          {
            role: "user",
            content: [
              ...images.map((image) => ({
                type: "file" as const,
                mediaType: image.mime,
                data: base64(image),
              })),
              { type: "text" as const, text: prompt },
            ],
          },
        ],
        maxOutputTokens: maxTokens,
        temperature: 0,
        // A second try would be a second paid call that the daily limits never saw
        maxRetries: 0,
        abortSignal: signal,
      }).catch((error: unknown) => {
        // Not JSON is for completeJson and chat to judge, as any other text
        if (NoObjectGeneratedError.isInstance(error))
          return { text: error.text ?? "", finishReason: error.finishReason }
        throw error
      })
      try {
        const { text, finishReason = "stop" } = await Promise.race([ask, late])
        if (!hasAnswer(got)) throw new ModelError("failed", got)
        return { text, finish: finishReason, usage: usageOf(got) }
      } catch (error) {
        if (error instanceof ModelError) throw error
        // Never the SDK's own error as cause: it holds the whole request, paper included, and causes get logged
        const cause = fault ?? new Error((error as Error).name)
        throw new ModelError(errorCode(cause), cause)
      }
    },
  }
}

export function errorCode(error: unknown): ModelErrorCode {
  const { name = "", message = String(error) } = (error ?? {}) as Partial<Error>
  if (/\b(3036|4006)\b|daily free allocation|neurons/i.test(message))
    return "daily_limit"
  if (
    /\b(3040|429|503)\b|capacity|too many requests|rate.?limit|overloaded/i.test(
      message
    )
  )
    return "busy"
  if (
    /TimeoutError|AbortError/.test(name) ||
    /\b(3007|3046|408|504)\b|timed? ?out/i.test(message)
  )
    return "timeout"
  return "failed"
}

/** Undefined when the service did not say. */
function usageOf(answer: unknown): Usage | undefined {
  const { usage, result } = (answer ?? {}) as {
    usage?: { prompt_tokens?: unknown; completion_tokens?: unknown }
    result?: unknown
  }
  const [input, output] = [usage?.prompt_tokens, usage?.completion_tokens]
  if (typeof input === "number" && typeof output === "number")
    return { input, output }
  return result ? usageOf(result) : undefined
}

/** Whether there is an answer at all. An empty text is one, nothing is not. */
function hasAnswer(answer: unknown): boolean {
  const { choices, response } = (answer ?? {}) as {
    choices?: { message?: { content?: unknown } }[]
    response?: unknown
  }
  return (choices?.[0]?.message?.content ?? response) != null
}

// ---------------------------------------------------------------- JSON answers
/** The schema as the model gets it. Its order is the order in which the model writes. */
export function jsonOf(schema: z.ZodType): z.core.JSONSchema.BaseSchema {
  const json = z.toJSONSchema(schema, {
    override: ({ jsonSchema }) => {
      // Lengths and bounds are checked by code that says in words what is wrong
      delete jsonSchema.minItems
      delete jsonSchema.minimum
      delete jsonSchema.maximum
      // An object with nothing in it lists that too, before additionalProperties
      if (jsonSchema.properties && !jsonSchema.required) {
        const { additionalProperties } = jsonSchema
        delete jsonSchema.additionalProperties
        Object.assign(jsonSchema, { required: [], additionalProperties })
      }
      // "string or null" in the short form, which is what the model always got
      const types = jsonSchema.anyOf?.map((s) =>
        Object.keys(s).join() === "type" ? s.type : undefined
      )
      if (types?.every(Boolean)) {
        jsonSchema.type = types as never
        delete jsonSchema.anyOf
      }
    },
  })
  delete json.$schema
  return json
}

export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/**
 * JSON in which brackets at the end of something were lost or doubled, a slip the model makes in deep formulas.
 * Only brackets are put in or left out, never a word or a number. What comes out is checked like any other answer.
 * Where a list may go on or its object may end, `close` chooses the second. checks.ts tries both ways.
 */
export function mended(text: string, close = false): unknown {
  const whole = parseJson(text)
  if (whole !== undefined) return whole
  const open: string[] = []
  let out = ""
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (quoted) {
      out += c
      if (c === "\\") out += text[++i] ?? ""
      else if (c === '"') quoted = false
      continue
    }
    if (c === '"') quoted = true
    // Another value where only a name can stand: the list before it was closed too early, or this object too late
    if (c === "," && open.at(-1) !== "]" && /^,\s*[[{]/.test(text.slice(i))) {
      const wasList = out.trimEnd().endsWith("]")
      if (open.includes("]") && (close || !wasList))
        while (open.at(-1) !== "]") out += open.pop()
      else if (wasList) {
        out = out.trimEnd().slice(0, -1)
        open.push("]")
      } else return undefined
    }
    if (c === "{" || c === "[") open.push(c === "{" ? "}" : "]")
    if (c === "}" || c === "]") {
      // Closes what was left open inside. One that closes nothing is left out
      if (!open.includes(c)) continue
      while (open.at(-1) !== c) out += open.pop()
      open.pop()
    }
    out += c
  }
  return quoted ? undefined : parseJson(out + open.reverse().join(""))
}

/** Asks a second time when the answer is cut off or does not fit the schema, then gives null. Service errors are passed on. */
export async function completeJson<T>(
  model: Model,
  request: Omit<ModelRequest, "schema"> & { schema: z.ZodType<T> }
): Promise<T | null> {
  const asked = { ...request, schema: jsonOf(request.schema) }
  for (let attempt = 0; attempt < 2; attempt++) {
    const { text, finish } = await model.complete(asked)
    if (finish !== "stop") continue
    const answer = parseJson(text)
    // The answer as it came, not Zod's copy of it. Extra keys are allowed: nobody reads them.
    if (request.schema.safeParse(answer).success) return answer as T
  }
  return null
}
