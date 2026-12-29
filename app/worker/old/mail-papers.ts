/** Finds the papers in an email, whatever program wrote it. Used only inside the Durable Object: this takes CPU time. */
import PostalMime, { type Attachment } from "postal-mime"
import { invalid } from "./errors"
import type { Paper } from "./papers"
import { sniff } from "./pdf"

/** A smaller picture in the text is a logo in a signature, not a paper. */
const MIN_INSIDE_TEXT = 10_000
/** Forwarded messages inside each other. */
const MAX_DEPTH = 3
const MAX_PARTS = 200
/** Mail programs add these by themselves. Anything else that nobody can read is refused, so that no paper is lost silently. */
const ADDED =
  /^(application\/(x-)?(pkcs7-signature|pgp-signature|pgp-keys|ics)|text\/(calendar|x-amp-html|(x-)?vcard)|message\/delivery-status)$/
const NOTE = /^ATT\d+\.(txt|html?)$/i

interface Part {
  name: string | null
  mime: string
  bytes: Uint8Array<ArrayBuffer>
  picture: boolean
  /** Shown inside the text, as phones and signatures do. */
  inside: boolean
}

export async function papersFromEmail(
  raw: ReadableStream<Uint8Array>
): Promise<{ papers: Paper[]; messageId?: string }> {
  // Read first: a broken connection may be tried again, a broken message may not
  const bytes = await new Response(raw).arrayBuffer()
  const { parts, messageId } = await open(bytes, 0).catch((error: unknown) => {
    console.error("email cannot be opened", error)
    throw invalid("This email could not be opened. Send the papers again.")
  })
  // Apple Mail puts everything inside the text, so there a photo counts next to a PDF
  const attached = parts.some((p) => !p.inside)
  const papers = parts.filter(
    (p) =>
      !p.picture ||
      (attached ? !p.inside : p.bytes.byteLength >= MIN_INSIDE_TEXT)
  )
  return {
    messageId,
    papers: papers.map(({ name, bytes }, i) => ({
      name: name ?? (papers.length > 1 ? `paper ${i + 1}` : "paper"),
      document: null,
      file: new Blob([bytes]),
    })),
  }
}

async function open(message: ArrayBuffer, depth: number) {
  const mail = await PostalMime.parse(message, { maxPartCount: MAX_PARTS })
  const parts: Part[] = []
  for (const a of mail.attachments) {
    const part = partOf(a)
    if (ADDED.test(part.mime) || (part.name && NOTE.test(part.name))) continue
    if (isMessage(part) && depth < MAX_DEPTH)
      parts.push(...(await open(part.bytes.buffer, depth + 1)).parts)
    else parts.push(part)
  }
  return { parts, messageId: mail.messageId }
}

function partOf(a: Attachment): Part {
  const bytes = new Uint8Array(a.content as ArrayBuffer)
  const kind = sniff(bytes)
  const picture = kind
    ? kind !== "application/pdf"
    : /^image\//.test(a.mimeType)
  const small = bytes.byteLength < MIN_INSIDE_TEXT
  return {
    name: a.filename?.trim() || null,
    mime: a.mimeType.toLowerCase(),
    bytes,
    picture,
    // Some programs mark real attachments as inline too, so there only a small picture is taken for a logo
    inside:
      a.related === true || (picture && a.disposition === "inline" && small),
  }
}
const isMessage = ({ mime, name }: Part) =>
  mime === "message/rfc822" || /\.eml$/i.test(name ?? "")
