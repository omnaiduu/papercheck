/** Sends results out: signed webhooks, emails, and the papers to the next workflow. Used only inside the Durable Object. */
import { eq } from "drizzle-orm"
import { orm } from "./orm"
import { deliveries } from "./schema"
import type {
  Action,
  ActionType,
  Cell,
  Verdict,
  WorkflowDefinition,
} from "../shared/types"
import {
  now,
  resultOf,
  type DeliveryRow,
  type RunResult,
  type RunRow,
} from "./db"
import { asRefusal } from "./errors"
import { followUp, REPLY } from "./intake"
import { runnerOf } from "./run"
import { readSetting, webhookSecret } from "./settings"

export const MAX_TRIES = 5
const TIMEOUT_MS = 10_000
const REPLY_CHARS = 1000

type Fetch = (input: string, init: RequestInit) => Promise<Response>
type Sender = { send(mail: EmailMessageBuilder): Promise<unknown> }
let testFetch: Fetch | null = null
let testEmail: Sender | null = null
export function setFetchForTests(
  f:
    ((input: RequestInfo | URL, init?: RequestInit) => Promise<Response>) | null
) {
  testFetch = f
}
export function setEmailForTests(
  sender: { send(mail: unknown): Promise<unknown> } | null
) {
  testEmail = sender
}

/** Null when we may call this address, else a plain reason. */
export function checkWebhookAddress(address: string): string | null {
  if (!URL.canParse(address)) return "This is not a web address."
  // The parsed host is used: 2130706433 and 0x7f.1 are other ways to write 127.0.0.1
  const { protocol, hostname, port, username, password } = new URL(address)
  const host = hostname.replace(/\.+$/, "").toLowerCase()
  if (protocol !== "https:") return "The address must start with https://."
  if (port) return "The address must not name a port."
  if (username || password) return "The address must not hold a password."
  if (host.startsWith("[") || /^[\d.]+$/.test(host))
    return "The address must have a name, not an IP address."
  if (!host.includes(".") || /\.(local|localhost|internal)$/.test(host))
    return "The address must be public."
  return null
}

type Outcome = {
  ok: boolean
  response: string
  /** What a webhook address wrote back. */
  reply?: string | null
  final?: boolean
}

const NO_ANSWER: Record<ActionType, string> = {
  webhook: "The address did not answer.",
  email: "The email could not be sent.",
  workflow: "The other workflow could not be started.",
}

/** One try of one delivery. The try is counted before it is made, so a crash can never lead to endless sending. */
export async function deliver(
  env: Env,
  run: RunRow,
  d: DeliveryRow,
  /** Remembers what was sent, in case the database does not answer right after it. */
  sent: { has(id: string): boolean; add(id: string): void }
): Promise<{ again: boolean; tries: number }> {
  if (sent.has(d.id)) {
    await save(env, d.id, "sent", { response: "Sent." })
    return { again: false, tries: d.attempts }
  }
  const tries = d.attempts + 1
  if (tries > MAX_TRIES) {
    await save(env, d.id, "failed", { response: "Stopped while sending." })
    return { again: false, tries }
  }
  await orm(env)
    .update(deliveries)
    .set({ attempts: tries, updated_at: now() })
    .where(eq(deliveries.id, d.id))
    .run()
  const outcome = await send(env, run, d).catch((error: unknown): Outcome => {
    console.error("delivery failed", d.id, error)
    return { ok: false, response: NO_ANSWER[d.type] }
  })
  if (outcome.ok) sent.add(d.id)
  const again = !outcome.ok && !outcome.final && tries < MAX_TRIES
  await save(
    env,
    d.id,
    outcome.ok ? "sent" : again ? "pending" : "failed",
    outcome
  )
  return { again, tries }
}
const save = (
  env: Env,
  id: string,
  status: DeliveryRow["status"],
  { response, reply = null }: Pick<Outcome, "response" | "reply">
) =>
  orm(env)
    .update(deliveries)
    .set({ status, response, reply, updated_at: now() })
    .where(eq(deliveries.id, id))
    .run()

async function send(env: Env, run: RunRow, d: DeliveryRow): Promise<Outcome> {
  const def = run.definition
  if (d.type === "webhook") return sendWebhook(env, run, def, d)
  if (d.type === "workflow") return startNext(env, run, d.target)
  // Without this line a new type of action would go out as an email
  d.type satisfies "email"
  const texts = await textsOf(env, run, def)
  if (d.action_id === REPLY)
    return sendEmail(
      env,
      d.target,
      `Papercheck: ${texts.workflow}`,
      replyText(run, texts)
    )
  const action: Partial<Action> =
    def.actions.find((a) => a.id === d.action_id) ?? {}
  return sendEmail(
    env,
    d.target,
    fill(action.subject || "{{workflow}}: {{verdict}}", texts),
    fill(action.body || "{{reason}}\n\n{{link}}", texts)
  )
}

/** What cannot work now is not tried again by itself. The owner may do so. */
async function startNext(
  env: Env,
  run: RunRow,
  workflowId: string
): Promise<Outcome> {
  try {
    const id = await followUp(env, run, workflowId)
    // Also when it was made before: that try may have been cut off before the start
    await runnerOf(id).start(id)
    return { ok: true, response: "Started." }
  } catch (error) {
    const refusal = asRefusal(error)
    if (!refusal) throw error
    return { ok: false, final: true, response: refusal.message }
  }
}

// ---------------------------------------------------------------- webhooks
async function sendWebhook(
  env: Env,
  run: RunRow,
  def: WorkflowDefinition,
  d: DeliveryRow
): Promise<Outcome> {
  const refused = checkWebhookAddress(d.target)
  if (refused) return { ok: false, final: true, response: refused }
  const body = JSON.stringify({
    id: d.id,
    type: "run.finished",
    timestamp: run.finished_at,
    data: {
      workflow: { id: run.workflow_id, name: def.name, version: run.version },
      runId: run.id,
      verdict: run.verdict,
      reason: run.reason,
      values: plainValues(resultOf(run)),
    },
  })
  const time = String(Math.floor(Date.now() / 1000))
  const init: RequestInit = {
    method: "POST",
    redirect: "manual",
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: {
      "Content-Type": "application/json",
      "User-Agent": "Papercheck",
      "webhook-id": d.id,
      "webhook-timestamp": time,
      "webhook-signature": `v1,${await sign(await webhookSecret(env), `${d.id}.${time}.${body}`)}`,
    },
    body,
  }
  const response = await (testFetch
    ? testFetch(d.target, init)
    : fetch(d.target, init))
  return {
    ok: response.ok,
    response: `The address answered ${response.status}.`,
    reply: await startOf(response),
  }
}

/** The first characters of a reply, or null. The status has already decided, so a reply that breaks off changes nothing. */
async function startOf({ body }: Response): Promise<string | null> {
  const decoder = new TextDecoder()
  let text = ""
  try {
    // Leaving the loop cancels the rest
    for await (const chunk of body ?? []) {
      text += decoder.decode(chunk as Uint8Array, { stream: true })
      if (text.length > 2 * REPLY_CHARS) break
    }
  } catch (error) {
    console.error("the reply of a webhook broke off", error)
  }
  const plain = text.replace(/[^\P{C}\n\t]/gu, "").trim()
  return [...plain].slice(0, REPLY_CHARS).join("") || null
}

/** Standard Webhooks: HMAC-SHA256 with the bytes behind "whsec_". */
async function sign(secret: string, text: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    Buffer.from(secret.replace(/^whsec_/, ""), "base64"),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  )
  return Buffer.from(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text))
  ).toString("base64")
}

function plainValues({ readings }: RunResult) {
  const plain = (cells: Record<string, Cell>) =>
    Object.fromEntries(
      // The first reading: a review changes nothing that is sent
      Object.entries(cells).map(([name, cell]) => [
        name,
        (cell.original ?? cell).value,
      ])
    )
  return {
    ...plain(readings?.cells ?? {}),
    ...Object.fromEntries(
      Object.entries(readings?.tables ?? {}).map(([name, t]) => [
        name,
        t.rows.map(plain),
      ])
    ),
  }
}

// ---------------------------------------------------------------- emails
const RESULT: Record<Verdict, string> = {
  pass: "Pass",
  problem: "Problem",
  not_sure: "Not sure",
}
type Texts = Record<"workflow" | "verdict" | "reason" | "link", string>

async function textsOf(
  env: Env,
  run: RunRow,
  def: WorkflowDefinition
): Promise<Texts> {
  return {
    workflow: def.name,
    verdict: run.verdict ? RESULT[run.verdict] : "Not checked",
    reason: run.reason ?? run.error ?? "",
    // The address of this app, saved when the owner signs in
    link: `${(await readSetting(env, "site_url")) ?? ""}/runs/${run.id}`,
  }
}
/** Fills the blanks in one pass, so text from a paper is never filled in again. */
const fill = (template: string, texts: Texts) =>
  template.replace(/\{\{\s*(\w+)\s*\}\}/g, (blank, name: string) =>
    name in texts ? texts[name as keyof Texts] : blank
  )
const replyText = (run: RunRow, t: Texts) =>
  run.verdict
    ? `Result: ${t.verdict}\n\n${t.reason}\n\n${t.link}`
    : `Your papers could not be checked. ${t.reason}\n\n${t.link}`

/** The recipient comes from the workflow or is an approved sender, never from a paper. */
export async function sendEmail(
  env: Env,
  to: string,
  subject: string,
  text: string
): Promise<Outcome> {
  if (!env.EMAIL_DOMAIN)
    return { ok: false, final: true, response: "Email is not set up." }
  try {
    await (testEmail ?? env.EMAIL).send({
      from: { email: `papercheck@${env.EMAIL_DOMAIN}`, name: "Papercheck" },
      to,
      subject: subject
        .replace(/\p{C}+/gu, " ")
        .trim()
        .slice(0, 200),
      text,
    })
  } catch (error) {
    console.error("email not sent", error)
    return notSent(error)
  }
  return { ok: true, response: "Sent." }
}
/** Cloudflare says why in a code. Only what can change by itself is tried again. */
const NEVER: Record<string, string> = {
  E_RECIPIENT_PLAN_RESTRICTED:
    "The free plan of Cloudflare sends only to addresses that were verified there, and this one was not.",
  E_RECIPIENT_NOT_ALLOWED: "Cloudflare may not send to this address.",
  E_RECIPIENT_SUPPRESSED:
    "Cloudflare does not send to this address any more, because earlier emails came back.",
}
function notSent(error: unknown): Outcome {
  const { code } = (error ?? {}) as { code?: unknown }
  if (typeof code !== "string" || !/^E_\w{1,60}$/.test(code))
    return { ok: false, response: NO_ANSWER.email }
  return Object.hasOwn(NEVER, code)
    ? { ok: false, final: true, response: NEVER[code] }
    : { ok: false, response: `${NO_ANSWER.email} (${code})` }
}
