/**
 * One turn of the chat about a rule, for both ways in: /api/chat of the website and the tRPC call `chat`.
 * Who may ask, how much, and what a visitor's draft may do are decided here.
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
import { examplesOf, summarizeExamples } from "./helper"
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
  /** Tell the model of the example papers of this workflow. The server reads them itself. */
  withExamples: z.literal(true).optional(),
})

export async function talk(
  c: Context<App>,
  { messages, workflowId, draft, withExamples }: z.output<typeof Talk>
): Promise<ChatReply> {
  // Only who may change the workflow gets here, so the examples are never another visitor's
  const stored = workflowId ? await editable(c, workflowId) : undefined
  const by = await writer(c)
  const length = messages.reduce((n, m) => n + m.content.length, 0)
  const fits = (more = 0) => {
    if (
      by &&
      (length + more > GUEST_CHAT_CHARS ||
        (JSON.stringify(draft) ?? "").length > GUEST_RULE_CHARS)
    )
      throw new Refusal(
        413,
        "too_large",
        "This chat is too long for the demo. Start again with a shorter rule."
      )
  }
  // Before the draft is read at all
  fits()
  const shown = validateDefinition(draft)
  const current = shown.ok ? shown.definition : stored?.definition
  const found =
    withExamples && stored
      ? await examplesOf(c.env, c.get("viewer"), stored.id)
      : []
  const examples =
    current && found.length ? summarizeExamples(current, found) : undefined
  fits(examples?.summary.length)
  const guest = stored ? stored.guest : (by?.guest ?? null)
  const others = (await workflowNames(c.env, guest)).filter(
    (w) => w.id !== workflowId
  )
  const model = modelOf(c.env, by)
  const today = dayIn(browserZone(c) ?? (await ownZone(c.env)), now())
  const reply = await chat(model, messages, current, others, today, examples)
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
