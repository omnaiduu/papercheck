/** Papers that arrive by email. Only approved senders whose address the mail provider has proven get any answer. */
import { nanoid } from "nanoid"
import { addressParser } from "postal-mime"
import { sendEmail } from "./actions"
import { findWorkflowByToken } from "./db"
import { runnerOf } from "./run"
import { approvedSenders } from "./settings"

const MAX_BYTES = 25 * 1024 * 1024

export async function email(
  message: ForwardableEmailMessage,
  env: Env
): Promise<void> {
  // Nobody is told why, but the owner can find it in the logs. No address is written there.
  const refuse = (why: string) => console.warn(`email refused: ${why}`)
  const workflow = await workflowAt(env, message.to)
  if (!workflow) return refuse("no workflow has this address")
  const [head, raw] = message.raw.tee()
  const sender = provenSender(message.headers, await firstResult(head))
  if (!sender) return refuse("the sender is not proven by DMARC")
  if (!(await approvedSenders(env)).includes(sender))
    return refuse("the sender is not approved")
  if (isAutomatic(message.headers)) return refuse("it is an automatic message")

  const answer = (text: string) =>
    sendEmail(env, sender, `Papercheck: ${workflow.definition.name}`, text)
  if (workflow.status !== "live")
    return void (await answer(
      "This workflow is not live, so your papers were not checked."
    ))
  if (message.rawSize > MAX_BYTES)
    return void (await answer(
      "This email is too large. Your papers were not checked."
    ))

  // Taking a large email apart needs more CPU time than this handler has
  const id = nanoid()
  const taken = await runnerOf(id).takeEmail(raw, {
    id,
    workflowId: workflow.id,
    sender,
  })
  if (!("refused" in taken)) return
  refuse(`the papers were not accepted (${taken.refused.code})`)
  await answer(`Your papers were not checked. ${taken.refused.message}`)
}

/** check+<token>@domain: one routing rule for check@domain then serves every workflow. */
async function workflowAt(env: Env, to: string) {
  const [, token, domain] =
    /^check\+([a-z0-9]+)@(.+)$/.exec(to.toLowerCase()) ?? []
  return token && domain === env.EMAIL_DOMAIN.toLowerCase()
    ? findWorkflowByToken(env, token)
    : null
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
  return fields.find((f) => name.test(f))?.replace(name, "").trim() ?? ""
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
