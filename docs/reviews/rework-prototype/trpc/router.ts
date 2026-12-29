import { z } from "zod"
import { analytics } from "../analytics"
import { listRuns, listWorkflows, runAccess, runDetail, visibleWorkflow } from "../db"
import { notFound, VERDICTS } from "../errors"
import { writer } from "../guests"
import { emailLog } from "../mailbox"
import { approvedSenders, webhookSecret } from "../settings"
import { anyone, ownerOnly, router } from "./init"
import { StoredShape } from "./shape"

const Id = z.object({ id: z.string().max(64) })
export const appRouter = router({
  workflows: router({
    list: anyone.query(({ ctx }) => listWorkflows(ctx.env, ctx.viewer)),
    analytics: anyone.input(Id.extend({ days: z.number().int().min(1).max(365).default(30) })).query(async ({ ctx, input }) =>
      analytics(ctx.env, ctx.viewer, await visibleWorkflow(ctx.env, ctx.viewer, input.id), input.days)),
    setStatus: anyone.input(Id.extend({ status: z.enum(["draft", "live", "paused"]) })).mutation(async ({ ctx, input }) => {
      await writer(ctx.c)
      return { id: input.id, status: input.status }
    }),
    save: anyone.input(StoredShape).mutation(({ input }) => ({ name: input.name })),
  }),
  runs: router({
    get: anyone.input(Id).query(async ({ ctx, input }) => {
      if (!(await runAccess(ctx.env, ctx.viewer, input.id))?.shown) throw notFound("run")
      return runDetail(ctx.env, ctx.viewer, input.id)
    }),
    list: anyone.input(z.object({ workflowId: z.string().optional(), verdict: z.enum(VERDICTS).optional(), before: z.string().optional() }))
      .query(({ ctx, input }) => listRuns(ctx.env, ctx.viewer, input)),
  }),
  settings: router({ get: ownerOnly.query(async ({ ctx }) => ({ approvedSenders: await approvedSenders(ctx.env), webhookSecret: await webhookSecret(ctx.env), emailDomain: ctx.env.EMAIL_DOMAIN })) }),
  emails: router({ log: anyone.query(({ ctx }) => emailLog(ctx.env, ctx.viewer)) }),
})
export type AppRouter = typeof appRouter
