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
  const workflow = await workflowAt(env, message.to)
  if (!workflow) return
  const sender = provenSender(message.headers)
  if (
    !sender ||
    !(await approvedSenders(env)).includes(sender) ||
    isAutomatic(message.headers)
  )
    return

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
  const taken = await runnerOf(id).takeEmail(message.raw, {
    id,
    workflowId: workflow.id,
    sender,
  })
  if ("refused" in taken)
    await answer(`Your papers were not checked. ${taken.refused.message}`)
}

async function workflowAt(env: Env, to: string) {
  const [, token, domain] =
    /^check-([a-z0-9]+)@(.+)$/.exec(to.toLowerCase()) ?? []
  return token && domain === env.EMAIL_DOMAIN.toLowerCase()
    ? findWorkflowByToken(env, token)
    : null
}

/** The address in the From line, in lower case, when DMARC has proven it. */
function provenSender(headers: Headers): string | null {
  const from = addressParser(headers.get("From") ?? "")
  const address = from.length === 1 ? from[0].address?.toLowerCase() : undefined
  const domain = address?.split("@")[1]
  return address &&
    domain &&
    dmarcPassed(headers.get("Authentication-Results") ?? "", domain)
    ? address
    : null
}

/**
 * Cloudflare puts its own header on top; the ones below it may be forged by the sender. `Headers` joins them all with
 * commas, so everything after the first comma is ignored. Quoted text and comments can hold words of the sender, so
 * they are removed first, and the first result in the plain text must be a pass too. Anything odd means no.
 */
function dmarcPassed(results: string, domain: string): boolean {
  const own = results
    .replace(/"(?:[^"\\]|\\.)*"/g, "")
    .replace(/\([^()]*\)/g, "")
    .split(",")[0]
    .toLowerCase()
  if (
    /["()]/.test(own) ||
    !/^pass\b/.test(results.toLowerCase().split("dmarc=")[1] ?? "")
  )
    return false
  const [server, ...checks] = own.split(";").map((part) => part.trim())
  const dmarc = checks.filter((c) => /^dmarc\s*=/.test(c))
  return (
    server === "mx.cloudflare.net" &&
    dmarc.length === 1 &&
    /^dmarc=pass(\s|$)/.test(dmarc[0]) &&
    dmarc[0].split(/\s+/).includes(`header.from=${domain}`)
  )
}

/** Never answer a machine: two of them could write to each other for ever. */
const isAutomatic = (headers: Headers) =>
  !/^\s*(no\s*)?$/i.test(headers.get("Auto-Submitted") ?? "") ||
  /bulk|list|junk|auto/i.test(headers.get("Precedence") ?? "")
