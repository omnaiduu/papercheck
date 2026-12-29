/** The settings table, and the daily page limit. */
import { eq, sql } from "drizzle-orm"
import { orm } from "./orm"
import { settings, usage } from "./schema"
import type { Context } from "hono"
import { DEFAULT_ZONE, isZone } from "../shared/day"
import type { App } from "./auth"
import { Refusal } from "./errors"
import {
  freePlan,
  releaseForGuest,
  reserveForGuest,
  type Counted,
} from "./limits"

export const readSetting = async (env: Env, key: string) =>
  (
    await orm(env)
      .select({ value: settings.value })
      .from(settings)
      .where(eq(settings.key, key))
      .get()
  )?.value ?? null

export async function saveSetting(env: Env, key: string, value: string) {
  await orm(env)
    .insert(settings)
    .values({ key, value })
    .onConflictDoUpdate({ target: settings.key, set: { value } })
    .run()
}

export async function approvedSenders(env: Env): Promise<string[]> {
  return JSON.parse(
    (await readSetting(env, "approved_senders")) ?? "[]"
  ) as string[]
}

/** Where the owner is. It decides what "today" is, unless a visitor's browser says where they are. */
export async function ownZone(env: Env): Promise<string> {
  const saved = await readSetting(env, "time_zone")
  return isZone(saved) ? saved : DEFAULT_ZONE
}
/** The time zone of a visitor's browser. Null for the owner, and when it says nothing usable: then `ownZone` counts. */
export function browserZone(c: Context<App>): string | null {
  const zone = c.req.header("X-Time-Zone")
  return !c.get("viewer").owner && isZone(zone) ? zone : null
}

/** Made on first use. Two first uses at the same moment get the same secret. */
export async function webhookSecret(env: Env): Promise<string> {
  const known = await readSetting(env, "webhook_secret")
  if (known) return known
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  await orm(env)
    .insert(settings)
    .values({
      key: "webhook_secret",
      value: `whsec_${Buffer.from(bytes).toString("base64")}`,
    })
    .onConflictDoNothing()
    .run()
  return (await readSetting(env, "webhook_secret"))!
}

// ---------------------------------------------------------------- the daily page limit
const utcDay = () => new Date().toISOString().slice(0, 10)
const pageLimit = (env: Env) => Number(env.PAGES_PER_DAY) || 0
const DAILY_LIMIT =
  "The daily page limit of this app is used up. It starts again at midnight UTC."

export async function pagesLeft(env: Env): Promise<number> {
  const row = await orm(env)
    .select({ pages: usage.pages })
    .from(usage)
    .where(eq(usage.day, utcDay()))
    .get()
  return Math.max(0, pageLimit(env) - (row?.pages ?? 0))
}

/** Counts pages before they are read. One statement, so that two runs can never take the same pages. */
export async function reservePages(
  env: Env,
  pages: number,
  by?: Counted | null
): Promise<void> {
  if (by) await reserveForGuest(env, "pages", pages, by)
  const limit = pageLimit(env)
  const row = await orm(env).get(
    sql`INSERT INTO ${usage} (day, pages) SELECT ${utcDay()}, ${pages} WHERE ${pages} <= ${limit}
      ON CONFLICT (day) DO UPDATE SET pages = pages + ${pages} WHERE pages + ${pages} <= ${limit} RETURNING pages`
  )
  if (row) return
  if (!by) throw new Refusal(429, "daily_limit", DAILY_LIMIT)
  await releaseForGuest(env, "pages", pages, by)
  throw freePlan()
}

export async function releasePages(
  env: Env,
  pages: number,
  by?: Counted | null
): Promise<void> {
  if (by) await releaseForGuest(env, "pages", pages, by)
  await orm(env)
    .update(usage)
    .set({ pages: sql`max(0, ${usage.pages} - ${pages})` })
    .where(eq(usage.day, utcDay()))
    .run()
}
