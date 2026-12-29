/** Visitors who use the demo without signing in: who they are, what is theirs, and their own keys and addresses. */
import { and, eq, sql } from "drizzle-orm"
import { orm } from "./orm"
import { guest_access } from "./schema"
import type { Context } from "hono"
import { getCookie, setCookie } from "hono/cookie"
import { bearer, keyedHash, networkOf, sha256, type App } from "./auth"
import { type StoredWorkflow } from "./db"
import { Refusal } from "./errors"
import { GUEST_HOURS, reserveForGuest, type Counted } from "./limits"

const COOKIE = "papercheck_guest"
const random = (bytes: number) => crypto.getRandomValues(new Uint8Array(bytes))

/** The guest hash of this browser, or null when it has made nothing yet. */
export async function readGuest(c: Context<App>): Promise<string | null> {
  const id = getCookie(c, COOKIE) ?? ""
  return /^[\w-]{43}$/.test(id) ? sha256(id) : null
}

/** For every write. Null for the owner. A browser without an id gets one, and each write renews it. */
export async function writer(c: Context<App>): Promise<Counted | null> {
  const viewer = c.get("viewer")
  if (viewer.owner) return null
  const id = viewer.guest
    ? getCookie(c, COOKIE)!
    : Buffer.from(random(32)).toString("base64url")
  setCookie(c, COOKIE, id, {
    httpOnly: true,
    secure: true,
    sameSite: "Lax",
    path: "/",
    maxAge: GUEST_HOURS * 3600,
  })
  const guest = viewer.guest ?? (await sha256(id))
  c.set("viewer", { owner: false, guest })
  return { guest, network: await networkHash(c) }
}
/** Another one every day, and without the key of the owner nobody can find the address behind it. */
const networkHash = (c: Context<App>) =>
  keyedHash(
    c.env,
    `network ${new Date().toISOString().slice(0, 10)} ${networkOf(c.req.header("CF-Connecting-IP") ?? "unknown")}`
  )

/** Something that is there for this person to see, but not to change. */
export const notYours = () =>
  new Refusal(
    403,
    "not_yours",
    "Only the person who made this can change it. You can make your own."
  )

// ---------------------------------------------------------------- keys and addresses
export const guestToken = async (env: Env, workflowId: string, guest: string) =>
  (
    await orm(env)
      .select({ token: guest_access.email_token })
      .from(guest_access)
      .where(
        and(
          eq(guest_access.workflow_id, workflowId),
          eq(guest_access.guest, guest)
        )
      )
      .get()
  )?.token ?? null

export async function saveGuestKey(
  env: Env,
  workflowId: string,
  by: Counted,
  hash: string
) {
  await reserveForGuest(env, "saves", 1, by)
  await orm(env)
    .insert(guest_access)
    .values({
      workflow_id: workflowId,
      guest: by.guest,
      counted: by,
      api_key_hash: hash,
      created_at: new Date().toISOString(),
    })
    .onConflictDoUpdate({
      target: [guest_access.workflow_id, guest_access.guest],
      set: { api_key_hash: hash },
    })
    .run()
}
/** Asking again changes nothing. */
export async function giveAddress(env: Env, workflowId: string, by: Counted) {
  if (await guestToken(env, workflowId, by.guest)) return
  await reserveForGuest(env, "saves", 1, by)
  await orm(env)
    .insert(guest_access)
    .values({
      workflow_id: workflowId,
      guest: by.guest,
      counted: by,
      email_token: emailToken(),
      created_at: new Date().toISOString(),
    })
    .onConflictDoUpdate({
      target: [guest_access.workflow_id, guest_access.guest],
      set: {
        email_token: sql`coalesce(${guest_access.email_token}, excluded.email_token)`,
      },
    })
    .run()
}
/** Only lower case letters and digits, because email addresses do not keep upper case. */
export const emailToken = () => Buffer.from(random(16)).toString("hex")

/** Whose address this is. */
export const accessByToken = async (env: Env, token: string) =>
  (await orm(env)
    .select({
      workflow_id: guest_access.workflow_id,
      counted: guest_access.counted,
    })
    .from(guest_access)
    .where(eq(guest_access.email_token, token))
    .get()) ?? null

/** Who holds the key of this request: the owner, a guest, or nobody (null). */
export async function keyHolder(
  c: Context<App>,
  workflow: Pick<StoredWorkflow, "id" | "api_key_hash" | "guest" | "public">
): Promise<{ by: Counted | null } | null> {
  const sent = bearer(c)
  if (!sent) return null
  const hash = await sha256(sent)
  if (workflow.api_key_hash === hash) return { by: null }
  if (!workflow.guest && !workflow.public) return null
  const found = await orm(c.env)
    .select({ guest: guest_access.guest })
    .from(guest_access)
    .where(
      and(
        eq(guest_access.workflow_id, workflow.id),
        eq(guest_access.api_key_hash, hash)
      )
    )
    .get()
  return found
    ? { by: { guest: found.guest, network: await networkHash(c) } }
    : null
}
