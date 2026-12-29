import { nanoid } from "nanoid"
import { z } from "zod"
import { dayIn } from "../../shared/day"
import { explain } from "../../shared/explain"
import type { ChatReply, WorkflowDefinition } from "../../shared/types"
import { validateDefinition } from "../../shared/validate"
import { analytics } from "../analytics"
import { sha256 } from "../auth"
import { chat } from "../chat"
import {
  listWorkflows,
  mayEdit,
  now,
  workflowNames,
  workflowOwner,
} from "../db"
import { invalid, Refusal } from "../errors"
import { giveAddress, notYours, saveGuestKey, writer } from "../guests"
import {
  GUEST_CHAT_CHARS,
  GUEST_RULE_CHARS,
  modelOf,
  reserveForGuest,
} from "../limits"
import { dropPapers } from "../papers"
import { browserZone, ownZone } from "../settings"
import {
  createWorkflow,
  deleteWorkflow,
  saveWorkflow,
  setKey,
  setStatus,
} from "../writes"
import { editable, notInDemo, visible, workflow } from "./access"
import { anyone, Id, router } from "./init"
import { checkRule } from "./rules"

/** The website must send a whole rule. The server still trusts nothing: the validator checks it and words the errors. */
const SentRule = z.unknown() as z.ZodType<unknown, WorkflowDefinition>

export const workflows = router({
  list: anyone.query(({ ctx: { c } }) => listWorkflows(c.env, c.get("viewer"))),
  get: anyone
    .input(Id)
    .query(({ ctx: { c }, input: { id } }) => workflow(c, id)),
  create: anyone
    .input(
      z.object({ definition: SentRule, public: z.boolean().default(false) })
    )
    .mutation(async ({ ctx: { c }, input }) => {
      const by = await writer(c)
      const definition = await checkRule(c.env, input.definition, {
        guest: by?.guest ?? null,
      })
      if (by && input.public) throw notInDemo("Only the owner can do that.")
      if (by) await reserveForGuest(c.env, "saves", 1, by)
      const id = await createWorkflow(
        c.env,
        { definition, public: input.public },
        by?.guest ?? null
      )
      return workflow(c, id)
    }),
  update: anyone
    .input(Id.extend({ definition: SentRule }))
    .mutation(async ({ ctx: { c }, input }) => {
      const { id } = input
      const found = await editable(c, id)
      const by = await writer(c)
      const definition = await checkRule(c.env, input.definition, found)
      if (by) await reserveForGuest(c.env, "saves", 1, by)
      await saveWorkflow(c.env, id, definition)
      return workflow(c, id)
    }),
  delete: anyone.input(Id).mutation(async ({ ctx: { c }, input }) => {
    const viewer = c.get("viewer")
    // Without reading the rule: a workflow whose stored rule is broken must still go
    const { id, guest } = await workflowOwner(c.env, viewer, input.id)
    if (!mayEdit(viewer, guest)) throw notYours()
    const papers = await deleteWorkflow(c.env, id)
    c.executionCtx.waitUntil(dropPapers(c.env, papers))
  }),
  setStatus: anyone
    .input(
      Id.extend({
        status: z.enum(["draft", "live", "paused"]),
        public: z.boolean().optional(),
      })
    )
    .mutation(async ({ ctx: { c }, input }) => {
      const { id, guest } = await editable(c, input.id)
      if (guest && input.public)
        throw notInDemo("Everyone can already see this workflow.")
      await setStatus(c.env, id, {
        status: input.status,
        public: input.public,
      })
      return workflow(c, id)
    }),
  createKey: anyone.input(Id).mutation(async ({ ctx: { c }, input }) => {
    const { id } = await visible(c, input.id)
    const key = `pc_${nanoid(40)}`
    const by = await writer(c)
    if (by) {
      await saveGuestKey(c.env, id, by, await sha256(key))
      return { key }
    }
    await setKey(c.env, id, await sha256(key))
    return { key }
  }),
  giveAddress: anyone.input(Id).mutation(async ({ ctx: { c }, input }) => {
    const { id } = await visible(c, input.id)
    const by = await writer(c)
    if (by && c.env.EMAIL_DOMAIN) await giveAddress(c.env, id, by)
    return workflow(c, id)
  }),
  analytics: anyone
    .input(Id.extend({ days: z.number().default(30) }))
    .query(async ({ ctx: { c }, input: { id, days } }) => {
      const found = await visible(c, id)
      if (!Number.isInteger(days) || days < 1 || days > 365)
        throw invalid("Choose between 1 and 365 days.")
      return analytics(c.env, c.get("viewer"), found, days)
    }),
})

const Talk = z.object({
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
export const talk = anyone
  .input(Talk)
  .mutation(async ({ ctx: { c }, input }) => {
    const { messages, workflowId, draft } = input
    const stored = workflowId ? await editable(c, workflowId) : undefined
    const by = await writer(c)
    if (
      by &&
      (messages.reduce((n, m) => n + m.content.length, 0) > GUEST_CHAT_CHARS ||
        (JSON.stringify(draft) ?? "").length > GUEST_RULE_CHARS)
    )
      throw new Refusal(
        413,
        "too_large",
        "This chat is too long for the demo. Start again with a shorter rule."
      )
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
  })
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
