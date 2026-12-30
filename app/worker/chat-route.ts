/**
 * POST /api/chat, for `useChat`. The browser sends the talk as UI messages, of which only the text of the person
 * and of the app is read. The answer is one message: the words as text, and the whole reply as `data-reply`.
 */
import { createUIMessageStream, createUIMessageStreamResponse } from "ai"
import type { Context } from "hono"
import { z } from "zod"
import type { ChatUIMessage } from "../shared/types"
import type { App } from "./auth"
import { badInput, Refusal } from "./errors"
import { talk, Talk } from "./talk"

const Sent = z.object({
  messages: z.array(
    z.object({
      // Never "system": only this server tells the model how to behave
      role: z.enum(["user", "assistant"]),
      parts: z.array(z.looseObject({ type: z.string() })),
    })
  ),
  workflowId: z.string().optional(),
  draft: z.unknown().optional(),
})

async function read(c: Context<App>) {
  if (!c.req.header("Content-Type")?.startsWith("application/json"))
    throw new Refusal(415, "wrong_type", "This request is not sent as JSON.")
  const json: unknown = await c.req.json().catch((error: unknown) => {
    if (!(error instanceof SyntaxError)) throw error
    throw new Refusal(400, "bad_request", "This request is not valid JSON.")
  })
  try {
    const { messages, workflowId, draft } = Sent.parse(json)
    // Files, tools and data that a browser puts in are left where they are
    return Talk.parse({
      messages: messages.map(({ role, parts }) => ({
        role,
        content: parts
          .map((p) =>
            p.type === "text" && typeof p.text === "string" ? p.text : ""
          )
          .join(""),
      })),
      workflowId,
      draft,
    })
  } catch (error) {
    throw error instanceof z.ZodError ? badInput(error) : error
  }
}

export async function serveChat(c: Context<App>): Promise<Response> {
  // The whole answer first: a refusal then has its status and its words, as everywhere else
  const reply = await talk(c, await read(c))
  const stream = createUIMessageStream<ChatUIMessage>({
    execute: ({ writer }) => {
      writer.write({ type: "start" })
      writer.write({ type: "text-start", id: "message" })
      writer.write({
        type: "text-delta",
        id: "message",
        delta: reply.message,
      })
      writer.write({ type: "text-end", id: "message" })
      writer.write({ type: "data-reply", data: reply })
      writer.write({ type: "finish" })
    },
  })
  const answer = createUIMessageStreamResponse({
    stream,
    headers: { "Cache-Control": "no-store" },
  })
  // Not `return answer`: that loses the cookies that were set on `c`
  return c.newResponse(answer.body, answer)
}
