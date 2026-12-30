import { z } from "zod"
import { isZone } from "../../shared/day"
import type { Session } from "../../shared/types"
import { logIn, logOut } from "../auth"
import { invalid } from "../errors"
import { emailLog } from "../mailbox"
import {
  approvedSenders,
  ownZone,
  pagesLeft,
  saveSetting,
  webhookSecret,
} from "../settings"
import { anyone, ownerOnly, router } from "./init"
import { deliveries, runs } from "./runs"
import { tests } from "./tests"
import { chatCall, workflows } from "./workflows"

const sessionOf = async (env: Env, owner: boolean): Promise<Session> => ({
  owner,
  pagesLeft: owner ? await pagesLeft(env) : null,
})
const session = router({
  get: anyone.query(({ ctx: { c } }) =>
    sessionOf(c.env, c.get("viewer").owner)
  ),
  signIn: anyone
    .input(z.object({ key: z.string() }))
    .mutation(async ({ ctx: { c }, input: { key } }) => {
      await logIn(c, key)
      // Emails are sent without a request at hand, so they need to know where this app lives
      await saveSetting(c.env, "site_url", new URL(c.req.url).origin)
      return sessionOf(c.env, true)
    }),
  signOut: anyone.mutation(({ ctx: { c } }) => {
    logOut(c)
    return sessionOf(c.env, false)
  }),
})

const settingsOf = async (env: Env) => ({
  approvedSenders: await approvedSenders(env),
  webhookSecret: await webhookSecret(env),
  /** Empty when email is not set up. */
  emailDomain: env.EMAIL_DOMAIN,
  timeZone: await ownZone(env),
})
const settings = router({
  get: ownerOnly.query(({ ctx: { c } }) => settingsOf(c.env)),
  /** What is left out stays as it was. */
  save: ownerOnly
    .input(
      z.object({
        approvedSenders: z.array(z.string()).max(100).optional(),
        timeZone: z.string().optional(),
      })
    )
    .mutation(async ({ ctx: { c }, input }) => {
      const { approvedSenders: list, timeZone } = input
      const senders = list && [
        ...new Set(list.map((s) => s.trim().toLowerCase())),
      ]
      const bad = senders?.find((s) => !z.email().safeParse(s).success)
      if (bad !== undefined)
        throw invalid(`"${bad.slice(0, 100)}" is not an email address.`)
      if (timeZone !== undefined && !isZone(timeZone))
        throw invalid(
          "This is not a time zone. Write a name such as Asia/Kolkata."
        )
      if (senders)
        await saveSetting(c.env, "approved_senders", JSON.stringify(senders))
      if (timeZone) await saveSetting(c.env, "time_zone", timeZone)
      return settingsOf(c.env)
    }),
})

export const appRouter = router({
  session,
  workflows,
  chat: chatCall,
  runs,
  tests,
  deliveries,
  settings,
  emails: router({
    log: anyone.query(({ ctx: { c } }) => emailLog(c.env, c.get("viewer"))),
  }),
})
export type AppRouter = typeof appRouter
