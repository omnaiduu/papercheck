/**
 * POST /api/chat, for `useChat`: one turn of the conversation that makes a rule. Here only access is checked and the
 * words are taken out; the turn runs in a Durable Object and its stream is passed on. Of the messages only the text
 * is read: tool parts that come back from a browser are not trusted. The one thing read besides is the person's
 * answer to a save card.
 */
import type { Context } from "hono"
import { z } from "zod"
import { dayIn } from "../shared/day"
import { validateDefinition } from "../shared/validate"
import type { App } from "./auth"
import { now } from "./db"
import { badInput, Refusal } from "./errors"
import { writer } from "./guests"
import { runnerOf } from "./run"
import { browserZone, ownZone } from "./settings"
import { fitsTheDemo } from "./talk"
import { editable, ownOrPublic } from "./trpc/access"

const MAX_WORDS = 8_000

const Sent = z.object({
  messages: z
    .array(
      z.object({
        // Never "system": only this server tells the model how to behave
        role: z.enum(["user", "assistant"]),
        parts: z.array(z.looseObject({ type: z.string() })),
      })
    )
    .min(1)
    .max(60),
  workflowId: z.string(),
  draft: z.unknown().optional(),
  newPapers: z.array(z.string()).max(20).optional(),
})
const Approved = z.object({
  type: z.literal("tool-save_rule"),
  state: z.literal("approval-responded"),
  toolCallId: z.string().max(200),
  input: z.object({ name: z.string().max(300) }),
  approval: z.object({
    id: z.string().max(200),
    approved: z.boolean(),
    signature: z.string().max(500).optional(),
  }),
})

async function read(c: Context<App>) {
  if (!c.req.header("Content-Type")?.startsWith("application/json"))
    throw new Refusal(415, "wrong_type", "This request is not sent as JSON.")
  const json: unknown = await c.req.json().catch((error: unknown) => {
    if (!(error instanceof SyntaxError)) throw error
    throw new Refusal(400, "bad_request", "This request is not valid JSON.")
  })
  const sent = Sent.safeParse(json)
  if (!sent.success) throw badInput(sent.error)
  return sent.data
}

export async function serveChat(c: Context<App>): Promise<Response> {
  const { messages, workflowId, draft, newPapers = [] } = await read(c)
  // Only the maker of the workflow and the owner get on, so its papers are never another visitor's
  await ownOrPublic(c, workflowId)
  await editable(c, workflowId)
  const by = await writer(c)
  const said = messages.map(({ role, parts }) => ({
    role,
    content: parts
      .map((p) =>
        p.type === "text" && typeof p.text === "string" ? p.text : ""
      )
      .filter(Boolean)
      .join("\n"),
  }))
  if (said.some((m) => m.role === "user" && m.content.length > MAX_WORDS))
    throw new Refusal(413, "too_large", "This message is too long.")
  const history = said.map((m) => ({
    ...m,
    content: m.content.slice(0, MAX_WORDS),
  }))
  if (by)
    fitsTheDemo(
      history.reduce((n, m) => n + m.content.length, 0),
      draft
    )

  const last = messages.at(-1)!
  const card =
    last.role === "assistant"
      ? last.parts
          .map((p) => Approved.safeParse(p).data)
          .find((p) => p !== undefined)
      : undefined
  if (last.role === "assistant" && !card)
    throw new Refusal(400, "bad_request", "There is nothing to answer.")
  const shown = validateDefinition(draft)
  const answer = await runnerOf(`chat:${workflowId}`).converse({
    workflowId,
    messages: history,
    draft: shown.ok ? shown.definition : undefined,
    newPapers,
    approval: card && {
      toolCallId: card.toolCallId,
      input: card.input,
      approvalId: card.approval.id,
      approved: card.approval.approved,
      signature: card.approval.signature,
    },
    by,
    viewer: c.get("viewer"),
    today: dayIn(browserZone(c) ?? (await ownZone(c.env)), now()),
  })
  // Not `return answer`: that loses the cookies that were set on `c`
  return c.newResponse(answer.body, answer)
}
