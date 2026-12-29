/** Who is asking: the owner's cookie, the login, and the key of a workflow. */
import { lt, sql } from "drizzle-orm"
import { orm } from "./orm"
import { login_tries } from "./schema"
import type { Context } from "hono"
import { getCookie, setCookie } from "hono/cookie"
import { createMiddleware } from "hono/factory"
import { Refusal } from "./errors"
import { readGuest } from "./guests"

/** Who is looking. `guest` is the hash of a visitor's browser. */
export interface Viewer {
  owner: boolean
  guest: string | null
}
export type App = { Bindings: Env; Variables: { viewer: Viewer } }

const COOKIE = "papercheck_session"
const DAYS = 7
const TRIES_A_MINUTE = 5
const encoder = new TextEncoder()

type Data = string | ArrayBuffer | Uint8Array
const hash = (data: Data) =>
  crypto.subtle.digest(
    "SHA-256",
    typeof data === "string"
      ? encoder.encode(data)
      : (data as Uint8Array<ArrayBuffer>)
  )
export const sha256 = async (data: Data) =>
  Buffer.from(await hash(data)).toString("hex")
/** Takes the same time wherever the first difference is, and does not tell the length. */
async function sameText(a: string, b: string): Promise<boolean> {
  return crypto.subtle.timingSafeEqual(await hash(a), await hash(b))
}
/** The key of a workflow that came with the request. */
export const bearer = (c: Context<App>) =>
  /^Bearer (\S{1,200})$/i.exec(c.req.header("Authorization") ?? "")?.[1]
/** Nobody can guess what was hashed without the key of the owner. */
export async function keyedHash(env: Env, text: string) {
  const signed = await crypto.subtle.sign(
    "HMAC",
    await sessionKey(env),
    encoder.encode(text)
  )
  return Buffer.from(signed).toString("hex")
}

const sessionKey = (env: Env) =>
  crypto.subtle.importKey(
    "raw",
    encoder.encode(`papercheck session ${env.OWNER_KEY}`),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  )

/** The cookie is "<end in ms>.<HMAC of it>". A new OWNER_KEY ends every session. */
async function isOwner(c: Context<App>): Promise<boolean> {
  const [, end, signature] =
    /^(\d{1,15})\.([\w-]{43})$/.exec(getCookie(c, COOKIE) ?? "") ?? []
  if (!end || !signature || !c.env.OWNER_KEY || Number(end) < Date.now())
    return false
  return crypto.subtle.verify(
    "HMAC",
    await sessionKey(c.env),
    Buffer.from(signature, "base64url"),
    encoder.encode(end)
  )
}

const cookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: "Lax",
  path: "/",
} as const

export async function logIn(c: Context<App>, key: string) {
  await countTry(c, "login")
  if (!c.env.OWNER_KEY || !(await sameText(key, c.env.OWNER_KEY)))
    throw new Refusal(401, "wrong_key", "This key is not right.")
  const end = String(Date.now() + DAYS * 86_400_000)
  const signature = await crypto.subtle.sign(
    "HMAC",
    await sessionKey(c.env),
    encoder.encode(end)
  )
  setCookie(
    c,
    COOKIE,
    `${end}.${Buffer.from(signature).toString("base64url")}`,
    {
      ...cookieOptions,
      maxAge: DAYS * 86_400,
    }
  )
}
export const logOut = (c: Context<App>) =>
  setCookie(c, COOKIE, "", { ...cookieOptions, maxAge: 0 })

/** One IPv6 home has many addresses, so only its network part counts: the first four of eight groups. */
export function networkOf(ip: string): string {
  if (!ip.includes(":")) return ip
  const [head, tail] = ip.split("::").map((s) => (s ? s.split(":") : []))
  const zeros = tail
    ? Array<string>(Math.max(0, 8 - head.length - tail.length)).fill("0")
    : []
  return [...head, ...zeros, ...(tail ?? [])].slice(0, 4).join(":")
}
/** Five tries a minute for each address and each kind of request. */
export async function countTry(c: Context<App>, what: "login" | "run") {
  const address = `${what} ${networkOf(c.req.header("CF-Connecting-IP") ?? "unknown")}`
  const now = Date.now()
  const db = orm(c.env)
  const [, counted] = await db.batch([
    db.delete(login_tries).where(lt(login_tries.started_at, now - 60_000)),
    db
      .insert(login_tries)
      .values({ address, started_at: now, tries: 1 })
      .onConflictDoUpdate({
        target: login_tries.address,
        set: { tries: sql`${login_tries.tries} + 1` },
      })
      .returning({ tries: login_tries.tries }),
  ])
  if (counted[0].tries > TRIES_A_MINUTE)
    throw new Refusal(
      429,
      "too_many_tries",
      "Too many tries. Wait a minute and try again."
    )
}

export const readSession = createMiddleware<App>(async (c, next) => {
  c.set("viewer", { owner: await isOwner(c), guest: await readGuest(c) })
  await next()
})
export const ownerOnly = createMiddleware<App>(async (c, next) => {
  if (!c.get("viewer").owner)
    throw new Refusal(
      401,
      "owner_only",
      "Only the owner can do this. Sign in first."
    )
  await next()
})

/** Browsers say where a request comes from. Another website must not act with the owner's cookie. */
export const sameOrigin = createMiddleware<App>(async (c, next) => {
  if (!["GET", "HEAD", "OPTIONS"].includes(c.req.method)) {
    const origin = c.req.header("Origin")
    const site = c.req.header("Sec-Fetch-Site")
    if (
      origin
        ? origin !== new URL(c.req.url).origin
        : site && site !== "same-origin" && site !== "none"
    )
      throw new Refusal(
        403,
        "other_site",
        "This request came from another website."
      )
  }
  await next()
})
