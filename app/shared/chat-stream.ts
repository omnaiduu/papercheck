/** The answer of /api/chat: one message, sent whole. The server and the made-up server of the website both use it. */
import { createUIMessageStream, createUIMessageStreamResponse } from "ai"
import type { ChatReply, ChatUIMessage } from "./types"

export function replyResponse(reply: ChatReply) {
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
  return createUIMessageStreamResponse({
    stream,
    headers: { "Cache-Control": "no-store" },
  })
}
