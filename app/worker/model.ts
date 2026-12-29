/** The only place that talks to a model. */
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
export function modelFor(env: Env): Model {
  if (testModel) return testModel
  return env.MODEL === "fake" ? fakeModel : cloudflareModel(env.AI)
}

// ---------------------------------------------------------------- Cloudflare Workers AI
const MODEL_NAME = "@cf/qwen/qwen3.8-27b"
const TIMEOUT_MS = 120_000

type Run = (
  model: string,
  input: object,
  options: { signal: AbortSignal }
) => Promise<unknown>

/** Buffer encodes in native code and does not copy the image first. */
const dataUrl = ({ mime, bytes }: Image) =>
  `data:${mime};base64,${Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64")}`

export function cloudflareModel(ai: Ai, timeoutMs = TIMEOUT_MS): Model {
  return {
    async complete({ prompt, images, schema, maxTokens }) {
      const input = {
        messages: [
          {
            role: "user",
            content: [
              ...images.map((image) => ({
                type: "image_url",
                image_url: { url: dataUrl(image) },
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
      }
      const signal = AbortSignal.timeout(timeoutMs)
      // The race also ends the wait when the binding does not listen to the signal
      const late = new Promise<never>((_, reject) =>
        signal.addEventListener(
          "abort",
          () => reject(new ModelError("timeout")),
          { once: true }
        )
      )
      try {
        // The generated types do not list this model yet
        const answer = (ai.run as unknown as Run).call(ai, MODEL_NAME, input, {
          signal,
        })
        const got = await Promise.race([answer, late])
        return { ...readAnswer(got), usage: usageOf(got) }
      } catch (error) {
        throw error instanceof ModelError
          ? error
          : new ModelError(errorCode(error), error)
      }
    },
  }
}

function errorCode(error: unknown): ModelErrorCode {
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

type Choice = {
  message?: { content?: unknown }
  text?: unknown
  finish_reason?: string | null
}
type Answer = {
  choices?: Choice[]
  response?: unknown
  finish_reason?: string
  result?: Answer
}

/** The usual shape is OpenAI's. Older models answer with `response`, and the REST API wraps both in `result`. */
function readAnswer(answer: unknown): { text: string; finish: string } {
  const a = (answer ?? {}) as Answer
  if (a.result) return readAnswer(a.result)
  const choice = a.choices?.[0]
  const content = choice?.message?.content ?? choice?.text ?? a.response
  if (content === undefined || content === null)
    throw new ModelError("failed", answer)
  return {
    text: asText(content),
    finish: choice?.finish_reason ?? a.finish_reason ?? "stop",
  }
}
function asText(content: unknown): string {
  if (typeof content === "string") return content
  if (
    Array.isArray(content) &&
    content.every((part) => typeof part?.text === "string")
  )
    return content.map((part) => part.text).join("")
  return JSON.stringify(content)
}

// ---------------------------------------------------------------- JSON answers
/** The part of JSON Schema that the requests use. */
export interface JsonSchema {
  type?: string | string[]
  enum?: string[]
  properties?: Record<string, JsonSchema>
  required?: string[]
  additionalProperties?: boolean
  items?: JsonSchema
  maxItems?: number
}
export const object = (properties: Record<string, JsonSchema>): JsonSchema => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
})
export const oneOf = (...values: string[]): JsonSchema => ({
  type: "string",
  enum: values,
})
export const listOf = (items: JsonSchema): JsonSchema => ({
  type: "array",
  items,
})
export const TEXT: JsonSchema = { type: "string" }

function typeOf(value: unknown) {
  if (value === null) return "null"
  if (Array.isArray(value)) return "array"
  return Number.isInteger(value) ? "integer" : typeof value
}
/** Extra keys are allowed: nobody reads them. */
function conforms(schema: JsonSchema, value: unknown): boolean {
  if (schema.type && ![schema.type].flat().includes(typeOf(value))) return false
  if (schema.enum && !schema.enum.includes(value as string)) return false
  if (Array.isArray(value))
    return value.every((v) => conforms(schema.items ?? {}, v))
  if (typeof value !== "object" || value === null) return true
  const o = value as Record<string, unknown>
  return (
    (schema.required ?? []).every((key) => Object.hasOwn(o, key)) &&
    Object.entries(schema.properties ?? {}).every(
      ([key, s]) => !Object.hasOwn(o, key) || conforms(s, o[key])
    )
  )
}

export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** Asks a second time when the answer is cut off or does not fit the schema, then gives null. Service errors are passed on. */
export async function completeJson<T>(
  model: Model,
  request: Omit<ModelRequest, "schema"> & { schema: JsonSchema }
): Promise<T | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const { text, finish } = await model.complete(request)
    if (finish !== "stop") continue
    const answer = parseJson(text)
    if (answer !== undefined && conforms(request.schema, answer))
      return answer as T
  }
  return null
}
