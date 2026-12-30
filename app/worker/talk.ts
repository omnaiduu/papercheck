/**
 * The tRPC call `chat`: one question or one draft. The conversation of the website is in chat-route.ts.
 */
import type { Context } from "hono"
import { z } from "zod"
import { dayIn } from "../shared/day"
import { explain } from "../shared/explain"
import type { ChatReply, WorkflowDefinition } from "../shared/types"
import { validateDefinition } from "../shared/validate"
import type { App } from "./auth"
import { chat } from "./chat"
import { now, workflowNames } from "./db"
import { Refusal } from "./errors"
import { writer } from "./guests"
import { GUEST_CHAT_CHARS, GUEST_RULE_CHARS, modelOf } from "./limits"
import { browserZone, ownZone } from "./settings"
import { editable } from "./trpc/access"

/** The website must send a whole rule. The server still trusts nothing: the validator checks it and words the errors. */
export const SentRule = z.unknown() as z.ZodType<unknown, WorkflowDefinition>

export const Talk = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(8_000),
      })
    )
    .min(1)
    .max(60),
  workflowId: z.string().optional(),
  /** What the person sees now: the last draft with their own changes. Not saved yet. */
  draft: SentRule.optional(),
})

export function fitsTheDemo(chars: number, draft: unknown) {
  if (
    chars > GUEST_CHAT_CHARS ||
    (JSON.stringify(draft) ?? "").length > GUEST_RULE_CHARS
  )
    throw new Refusal(
      413,
      "too_large",
      "This chat is too long for the demo. Start again with a shorter rule."
    )
}

export async function talk(
  c: Context<App>,
  { messages, workflowId, draft }: z.output<typeof Talk>
): Promise<ChatReply> {
  // Only who may change the workflow gets here, so the examples are never another visitor's
  const stored = workflowId ? await editable(c, workflowId) : undefined
  const by = await writer(c)
  const length = messages.reduce((n, m) => n + m.content.length, 0)
  // Before the draft is read at all
  if (by) fitsTheDemo(length, draft)
  const shown = validateDefinition(draft)
  const current = shown.ok ? shown.definition : stored?.definition
  const guest = stored ? stored.guest : (by?.guest ?? null)
  const others = (await workflowNames(c.env, guest)).filter(
    (w) => w.id !== workflowId
  )
  const model = modelOf(c.env, by)
  const today = dayIn(browserZone(c) ?? (await ownZone(c.env)), now())
  const reply = await chat(model, messages, current, others, today)
  return guest ? withoutSending(reply) : reply
}
/** A guest workflow cannot send emails or call webhooks, so its draft does not promise it. */
function withoutSending(reply: ChatReply): ChatReply {
  const { draft } = reply
  const actions = draft?.actions.filter((a) => a.type === "workflow")
  if (!draft || !actions || actions.length === draft.actions.length)
    return reply
  const definition = { ...draft, actions }
  return {
    ...reply,
    message: `${reply.message} I left out the email or webhook: this demo cannot send them. You see the result in the app.`,
    draft: definition,
    explanation: explain(definition),
  }
}
