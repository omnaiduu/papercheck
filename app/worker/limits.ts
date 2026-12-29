/** What may be used in a day. Everything that could cost money or lock the owner out is decided by these numbers. */
import { and, eq, inArray, sql } from "drizzle-orm"
import { listed, orm } from "./orm"
import { day_use, type Counted as CountedShape } from "./schema"
import type { z } from "zod"
import { Refusal } from "./errors"
import {
  ModelError,
  modelFor,
  type Model,
  type ModelRequest,
  type Usage,
} from "./model"

/** For each UTC day: one guest, one network address, all guests together. The owner keeps the rest of PAGES_PER_DAY (40). */
export const GUEST_LIMITS = {
  /** Pages that are read. */
  pages: { guest: 8, network: 16, all: 24 },
  /** Requests to the AI model, for whatever they are. */
  requests: { guest: 20, network: 40, all: 80 },
  /** Rules saved, keys and addresses made. */
  saves: { guest: 20, network: 40, all: 200 },
  /** Files kept as test papers. */
  tests: { guest: 5, network: 10, all: 20 },
} as const
/** What the AI model may take in a day. Workers AI gives 10,000 neurons free. All guests together get a part of them. */
export const NEURONS = { everyone: 10_000, guests: 6_000 }
/** Neurons for one token of @cf/qwen/qwen3.8-27b: developers.cloudflare.com/workers-ai/platform/pricing, 29 December 2026. */
const PRICE = { input: 40_909 / 1e6, output: 290_909 / 1e6 }
export const GUEST_CHAT_CHARS = 12_000
export const GUEST_RULE_CHARS = 32_000
export const GUEST_HOURS = 24

/** In whose limits something counts. Both are hashes. */
export type Counted = z.infer<typeof CountedShape>
type Kind = keyof typeof GUEST_LIMITS

/** Visitors are not told which limit it was. */
export const freePlan = () =>
  new Refusal(
    429,
    "daily_limit",
    "The free plan is used up for now. Please try again tomorrow."
  )

const utcDay = () => new Date().toISOString().slice(0, 10)

// ---------------------------------------------------------------- counting
type Counter = { who: string; most: number }
/** All counters go up, or none. One statement, so that parallel requests can never share the last place. */
async function reserve(env: Env, kind: string, n: number, counters: Counter[]) {
  const day = utcDay()
  const list = JSON.stringify(counters)
  const results = await orm(env).all(
    sql`INSERT INTO ${day_use} (day, kind, who, used)
     SELECT ${day}, ${kind}, value ->> 'who', ${n} FROM json_each(${list}) WHERE NOT EXISTS (
       SELECT 1 FROM json_each(${list}) l LEFT JOIN ${day_use} u ON u.day = ${day} AND u.kind = ${kind} AND u.who = l.value ->> 'who'
       WHERE coalesce(u.used, 0) + ${n} > l.value ->> 'most')
     ON CONFLICT (day, kind, who) DO UPDATE SET used = used + excluded.used RETURNING who`
  )
  return results.length > 0
}
/** Puts right what was reserved. `day` is the day of the reservation, also after midnight. */
const change = (
  env: Env,
  day: string,
  kind: string,
  n: number,
  counters: Counter[]
) =>
  orm(env)
    .update(day_use)
    .set({ used: sql`max(0, ${day_use.used} + ${n})` })
    .where(
      and(
        eq(day_use.day, day),
        eq(day_use.kind, kind),
        inArray(day_use.who, listed(counters.map((c) => c.who)))
      )
    )
    .run()

const countersOf = (kind: Kind, by: Counted): Counter[] => [
  { who: `guest ${by.guest}`, most: GUEST_LIMITS[kind].guest },
  { who: `network ${by.network}`, most: GUEST_LIMITS[kind].network },
  { who: "guests", most: GUEST_LIMITS[kind].all },
]
export async function reserveForGuest(
  env: Env,
  kind: Kind,
  n: number,
  by: Counted
): Promise<void> {
  if (!(await reserve(env, kind, n, countersOf(kind, by)))) throw freePlan()
}
export const releaseForGuest = (env: Env, kind: Kind, n: number, by: Counted) =>
  change(env, utcDay(), kind, -n, countersOf(kind, by))

// ---------------------------------------------------------------- the AI model
const neurons = ({ input, output }: Usage) =>
  input * PRICE.input + output * PRICE.output
/** Before the call. A page image is about 1,500 tokens, and most answers are far shorter than the most they may be. */
const guess = ({ prompt, images, schema, maxTokens }: ModelRequest) =>
  neurons({
    input:
      (prompt.length + JSON.stringify(schema).length) / 3 +
      1_500 * images.length,
    output: Math.min(maxTokens, 1_000),
  })

/** The only way to the model. Every request counts, also a second try and one that failed. */
export function modelOf(env: Env, by: Counted | null | undefined): Model {
  const model = modelFor(env)
  const counters = [
    { who: "everyone", most: NEURONS.everyone },
    ...(by ? [{ who: "guests", most: NEURONS.guests }] : []),
  ]
  return {
    async complete(request) {
      const day = utcDay()
      const guessed = guess(request)
      if (by) await reserveForGuest(env, "requests", 1, by)
      if (!(await reserve(env, "neurons", guessed, counters)))
        throw by ? freePlan() : new ModelError("daily_limit")
      /** Without a number from the service the guess stays. */
      const settle = async (usage: Usage | undefined) => {
        if (usage)
          await change(env, day, "neurons", neurons(usage) - guessed, counters)
      }
      try {
        const answer = await model.complete(request)
        await settle(answer.usage)
        return answer
      } catch (error) {
        if (!(error instanceof ModelError)) throw error
        await settle(error.usage)
        throw by && error.code === "daily_limit" ? freePlan() : error
      }
    },
  }
}
