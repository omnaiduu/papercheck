/** Raw emails for the tests. */
import { base64, text } from "./helpers"

export interface MailFile {
  name?: string | null
  bytes: Uint8Array
  mime?: string
  /** "attachment" unless told otherwise. */
  disposition?: string | null
  cid?: string
}
export type Part = string[]
export const filePart = (f: MailFile): Part => {
  const { name = "paper", mime = "application/octet-stream" } = f
  const disposition = f.disposition === undefined ? "attachment" : f.disposition
  return [
    `Content-Type: ${mime}${name ? `; name="${name}"` : ""}`,
    ...(disposition
      ? [
          `Content-Disposition: ${disposition}${name ? `; filename="${name}"` : ""}`,
        ]
      : []),
    ...(f.cid ? [`Content-ID: <${f.cid}>`] : []),
    "Content-Transfer-Encoding: base64",
    "",
    base64(f.bytes).replace(/.{76}/g, "$&\r\n"),
  ]
}
export const textPart = (words = "Hello", type = "plain"): Part => [
  `Content-Type: text/${type}; charset=utf-8`,
  "",
  words,
]
let boundaries = 0
export const multipart = (kind: string, parts: Part[]): Part => {
  const b = `b${++boundaries}`
  return [
    `Content-Type: multipart/${kind}; boundary="${b}"`,
    "",
    ...parts.flatMap((p) => [`--${b}`, ...p]),
    `--${b}--`,
  ]
}
/** A forwarded message as a part. */
export const forwarded = (
  body: Part,
  disposition: string | null = "attachment"
): Part => [
  "Content-Type: message/rfc822",
  ...(disposition ? [`Content-Disposition: ${disposition}`] : []),
  "",
  "From: Old <old@company.test>",
  "Subject: The first message",
  "MIME-Version: 1.0",
  ...body,
]

export function email(
  to: string,
  o: {
    from?: string
    files?: MailFile[]
    body?: Part
    head?: [string, string][]
  } = {}
): ForwardableEmailMessage {
  const { from = "anna@company.test", files = [], head = [] } = o
  const fields: [string, string][] = [
    ...head,
    ["From", from],
    ["To", to],
    ["Subject", "Papers"],
    ["Message-ID", `<${crypto.randomUUID()}@company.test>`],
    ["MIME-Version", "1.0"],
  ]
  const body =
    o.body ?? multipart("mixed", [textPart(), ...files.map(filePart)])
  const raw = text(
    [...fields.map(([k, v]) => `${k}: ${v}`), ...body, ""].join("\r\n")
  )
  return {
    from,
    to,
    headers: new Headers(fields),
    raw: new Response(raw).body!,
    rawSize: raw.length,
    async reply() {
      throw new Error("nothing is replied this way")
    },
  } as unknown as ForwardableEmailMessage
}
