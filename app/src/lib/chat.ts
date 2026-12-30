/** The chat of the rule, apart from api.ts so that only the page that needs it loads the AI SDK. */
import { DefaultChatTransport } from "ai"
import type { ChatUIMessage } from "@shared/types"
import { send } from "./trpc"

/**
 * The way of `useChat` to the server. A call sends `workflowId` and `draft` with it: the rule on the screen,
 * so that the next answer changes only what was asked. Of the messages only the words are sent.
 */
export const chatTransport = new DefaultChatTransport<ChatUIMessage>({
  api: new URL("/api/chat", window.location.origin).href,
  fetch: send,
  prepareSendMessagesRequest: ({ messages, body }) => ({
    body: {
      ...body,
      messages: messages.map((m) => ({
        ...m,
        parts: m.parts.filter((p) => p.type === "text"),
      })),
    },
  }),
})
