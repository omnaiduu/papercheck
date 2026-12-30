import { nanoid } from "nanoid"
import { z } from "zod"
import { analytics } from "../analytics"
import { hasNoRule } from "../../shared/chat-types"
import { sha256 } from "../auth"
import { listWorkflows, mayEdit, workflowOwner } from "../db"
import { invalid } from "../errors"
import { giveAddress, notYours, saveGuestKey, writer } from "../guests"
import { reserveForGuest } from "../limits"
import { dropPapers } from "../papers"
import { SentRule, Talk, talk } from "../talk"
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
      const { id, guest, definition } = await editable(c, input.id)
      if (input.status === "live" && hasNoRule(definition))
        throw invalid("There is no rule yet.")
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

export const chatCall = anyone
  .input(Talk)
  .mutation(({ ctx: { c }, input }) => talk(c, input))
