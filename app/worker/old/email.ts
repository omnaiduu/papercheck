/**
 * Papers that arrive by email. The address of the owner takes them only from approved senders whom the mail provider has
 * proven, and answers them. The address of a guest takes them from anyone and answers nobody: the result is in the app.
 */
import { nanoid } from "nanoid"
import { addressParser } from "postal-mime"
import { findWorkflowByToken, getWorkflow, type StoredWorkflow } from "./db"
import { accessByToken } from "./guests"
import type { Counted } from "./limits"
import { countRefused, noteEmail, reasonOf } from "./mailbox"
import { runnerOf } from "./run"
import { approvedSenders } from "./settings"

const MAX_BYTES = 25 * 1024 * 1024
const NOT_LIVE = "This workflow is not live, so your papers were not checked."
const TOO_LARGE = "This email is too large. Your papers were not checked."
const FAULT =
  "There was a technical fault. The mail service of the sender will try again."

export async function email(
  message: ForwardableEmailMessage,
  env: Env
): Promise<void> {
  const at = await whoseAddress(env, message.to)
  if (!at) return refuse(env, "No workflow has this address.")
  const { workflow, by } = at
  const [head, raw] = by ? [null, message.raw] : message.raw.tee()
  const id = nanoid()
  const note = { id, workflowId: workflow.id, guest: by?.guest }

  let sender: string | undefined
  if (head) {
    const proven = provenSender(message.headers, await firstResult(head))
    if (!proven) return refuse(env, "Nobody proved who sent it (DMARC).")
    if (!(await approvedSenders(env)).includes(proven))
      return refuse(env, "The sender is not approved.")
    sender = proven
  }
  if (isAutomatic(message.headers))
    return noteEmail(env, {
      ...note,
      reason: "It was an automatic message, so it was left alone.",
    })

  const answer = async (text: string, reason: string) => {
    console.warn(`email refused: ${reason}`)
    await noteEmail(env, { ...note, reason, answered: Boolean(sender) })
    if (sender)
      await runnerOf(id).sendAnswer({
        id,
        to: sender,
        subject: `Papercheck: ${workflow.definition.name}`,
        text,
      })
  }
  if (workflow.status !== "live")
    return answer(NOT_LIVE, "The workflow was not live.")
  if (message.rawSize > MAX_BYTES)
    return answer(TOO_LARGE, "The email was too large.")

  // Taking a large email apart needs more CPU time than this handler has
  const taken = await runnerOf(id)
    .takeEmail(raw, { id, workflowId: workflow.id, by, sender })
    .catch(async (error: unknown) => {
      await noteEmail(env, { ...note, reason: FAULT }).catch(() => {})
      throw error
    })
  if ("refused" in taken)
    return answer(
      `Your papers were not checked. ${taken.refused.message}`,
      reasonOf(taken.refused)
    )
  await noteEmail(env, { ...note, runId: taken.runId })
}

/** Nobody is told why, but the owner sees how often it happened. No address is written down. */
async function refuse(env: Env, why: string) {
  console.warn(`email refused: ${why}`)
  await countRefused(env, why)
}

/** check+<token>@domain: one routing rule for check@domain then serves every workflow. */
async function whoseAddress(
  env: Env,
  to: string
): Promise<{ workflow: StoredWorkflow; by: Counted | null } | null> {
  const [, token, domain] =
    /^check\+([a-z0-9]+)@(.+)$/.exec(to.toLowerCase()) ?? []
  if (!token || domain !== env.EMAIL_DOMAIN.toLowerCase()) return null
  const own = await findWorkflowByToken(env, token)
  // The maker of a guest workflow gets an address like any other guest
  if (own) return own.guest ? null : { workflow: own, by: null }
  const access = await accessByToken(env, token)
  if (!access) return null
  const workflow = await getWorkflow(env, access.workflow_id)
  if (!workflow.guest && !workflow.public) return null
  return { workflow, by: JSON.parse(access.counted) as Counted }
}

/** The address in the From line, in lower case, when DMARC has proven it. */
function provenSender(headers: Headers, result: string): string | null {
  const from = addressParser(headers.get("From") ?? "")
  const address = from.length === 1 ? from[0].address?.toLowerCase() : undefined
  const domain = address?.split("@")[1]
  return address && domain && dmarcPassed(result, domain) ? address : null
}

const MAX_HEAD = 64 * 1024
/**
 * The first Authentication-Results field of the raw message. Cloudflare puts its own on top; those below may be forged.
 * `message.headers` joins them all, so it cannot tell where the first one ends.
 */
async function firstResult(raw: ReadableStream<Uint8Array>): Promise<string> {
  const reader = raw.getReader()
  const decoder = new TextDecoder("latin1")
  let head = ""
  while (!/\r?\n\r?\n/.test(head) && head.length < MAX_HEAD) {
    const { done, value } = await reader.read()
    if (done) break
    head += decoder.decode(value, { stream: true })
  }
  // Not awaited: the other half of the message has not been read yet
  void reader.cancel()
  const fields = head
    .split(/\r?\n\r?\n/)[0]
    .replace(/\r?\n[ \t]+/g, " ")
    .split(/\r?\n/)
  const name = /^authentication-results\s*:/i
  return (
    fields
      .find((f) => name.test(f))
      ?.replace(name, "")
      .trim() ?? ""
  )
}

/**
 * The field repeats words chosen by the sender, such as the envelope address. Cloudflare's own DMARC result is always
 * in it, so a second one anywhere, also inside quotes, means that somebody tried to add theirs.
 */
function dmarcPassed(result: string, domain: string): boolean {
  const own = result.toLowerCase()
  const found = own.match(/(?<!policy\.)dmarc\s*=/g)
  const passed = /;\s*dmarc=pass\s+header\.from=([^\s;]+)/.exec(own)
  return (
    /^mx\.cloudflare\.net\s*;/.test(own) &&
    found?.length === 1 &&
    passed?.[1] === domain
  )
}

/** Never answer a machine: two of them could write to each other for ever. */
const isAutomatic = (headers: Headers) =>
  !/^\s*(no\s*)?$/i.test(headers.get("Auto-Submitted") ?? "") ||
  /bulk|list|junk|auto/i.test(headers.get("Precedence") ?? "")
