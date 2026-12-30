/** The chat of the rule, apart from api.ts so that only the page that needs it loads the AI SDK. */
import { DefaultChatTransport } from "ai"
import type { RuleChatMessage } from "@shared/chat-types"
import { send } from "./trpc"

/**
 * The way of `useChat` to the server. A call sends `workflowId`, `draft` and `newPapers` with it (`ChatRequest`).
 * The messages go whole: an approval is part of one. The server trusts no tool output that a browser sends.
 */
export const chatTransport = new DefaultChatTransport<RuleChatMessage>({
  api: new URL("/api/chat", window.location.origin).href,
  fetch: send,
})
