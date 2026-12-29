import { nanoid } from "nanoid"
import { z } from "zod"
import { dayIn } from "../../shared/day"
import { explain } from "../../shared/explain"
import type { ChatReply, WorkflowDefinition } from "../../shared/types"
import { validateDefinition } from "../../shared/validate"
import { analytics } from "../analytics"
import { sha256 } from "../auth"
import { chat } from "../chat"
import { listWorkflows, now, workflowNames } from "../db"
import { invalid, notFound, Refusal } from "../errors"
import { emailToken, giveAddress, saveGuestKey, writer } from "../guests"
import {
  GUEST_CHAT_CHARS,
  GUEST_RULE_CHARS,
  modelOf,
  reserveForGuest,
} from "../limits"
import { dropPapers } from "../papers"
import { browserZone, ownZone } from "../settings"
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
      const definition = JSON.stringify(
        await checkRule(c.env, input.definition, { guest: by?.guest ?? null })
      )
      if (by && input.public) throw notInDemo("Only the owner can do that.")
      if (by) await reserveForGuest(c.env, "saves", 1, by)
      const id = nanoid()
      const at = now()
      await c.env.DB.batch([
        c.env.DB.prepare(
          "INSERT INTO workflows (id, public, definition, email_token, guest, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
        ).bind(
          id,
          Number(input.public),
          definition,
          emailToken(),
          by?.guest ?? null,
          at,
          at
        ),
        c.env.DB.prepare(
          "INSERT INTO workflow_versions (workflow_id, version, definition, created_at) VALUES (?, 1, ?, ?)"
        ).bind(id, definition, at),
      ])
      return workflow(c, id)
    }),
  update: anyone
    .input(Id.extend({ definition: SentRule }))
    .mutation(async ({ ctx: { c }, input }) => {
      const { id } = input
      const found = await editable(c, id)
      const by = await writer(c)
      const definition = JSON.stringify(
        await checkRule(c.env, input.definition, found)
      )
      if (by) await reserveForGuest(c.env, "saves", 1, by)
      const [changed] = await c.env.DB.batch([
        c.env.DB.prepare(
          "UPDATE workflows SET version = version + 1, status = 'draft', definition = ?, updated_at = ? WHERE id = ?"
        ).bind(definition, now(), id),
        c.env.DB.prepare(
          `INSERT INTO workflow_versions (workflow_id, version, definition, created_at)
       SELECT id, version, definition, updated_at FROM workflows WHERE id = ?`
        ).bind(id),
      ])
      if (!changed.meta.changes) throw notFound("workflow")
      return workflow(c, id)
    }),
  delete: anyone.input(Id).mutation(async ({ ctx: { c }, input }) => {
    const { id } = await editable(c, input.id)
    // Together, so that no run can come in between and lose track of its papers
    const [papers, deleted] = await c.env.DB.batch<{ id: string }>([
      c.env.DB.prepare(
        `SELECT rf.file_id AS id FROM run_files rf JOIN runs r ON r.id = rf.run_id WHERE r.workflow_id = ?1
     UNION SELECT f.value ->> 'id' FROM test_cases t, json_each(t.files) f WHERE t.workflow_id = ?1`
      ).bind(id),
      c.env.DB.prepare("DELETE FROM workflows WHERE id = ? RETURNING id").bind(
        id
      ),
    ])
    if (!deleted.results.length) throw notFound("workflow")
    c.executionCtx.waitUntil(
      dropPapers(
        c.env,
        papers.results.map((f) => f.id)
      )
    )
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
      await c.env.DB.prepare(
        "UPDATE workflows SET status = ?, public = coalesce(?, public), updated_at = ? WHERE id = ?"
      )
        .bind(
          input.status,
          input.public === undefined ? null : Number(input.public),
          now(),
          id
        )
        .run()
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
    await c.env.DB.prepare("UPDATE workflows SET api_key_hash = ? WHERE id = ?")
      .bind(await sha256(key), id)
      .run()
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
