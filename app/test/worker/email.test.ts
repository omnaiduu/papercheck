import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test"
import { beforeEach, describe, expect, it } from "vitest"
import type { RunSummary, Workflow } from "../../shared/types"
import worker from "../../worker/index"
import { setModelForTests } from "../../worker/model"
import {
  asOwner,
  badForm,
  base64,
  catchMail,
  env,
  finished,
  fresh,
  getRun,
  newWorkflow,
  pause,
  png,
  recipients,
  scripted,
  setting,
  text,
  type Mail,
  query,
} from "./helpers"

/** Another one for each test, so that a late answer to an earlier test is not counted. */
let OWNER = ""
let tests = 0
const PASS =
  "mx.cloudflare.net; dkim=pass header.d=company.test; spf=pass smtp.mailfrom=company.test; dmarc=pass header.from=company.test policy.dmarc=reject"
const FAIL = PASS.replace("dmarc=pass", "dmarc=fail").replace(
  "dkim=pass",
  "dkim=fail"
)
let outbox: Mail[]
let w: Workflow
beforeEach(async () => {
  await fresh()
  OWNER = `anna-${++tests}@company.test`
  outbox = catchMail()
  setModelForTests(scripted({ read: badForm }))
  await setting("approved_senders", JSON.stringify([OWNER]))
  w = await newWorkflow()
})
interface Options {
  to?: string
  envelope?: string
  from?: string
  auth?: string[]
  id?: string
  file?: { name: string; mime: string; bytes: Uint8Array }
  /** Pictures inside the text, the way phones and signatures add them. */
  inside?: Uint8Array[]
  /** No ordinary attachment. */
  bare?: boolean
}
async function receive(o: Options = {}) {
  const {
    to = w.emailAddress!,
    from = OWNER,
    envelope = from,
    auth = [PASS],
    id = `<${crypto.randomUUID()}@company.test>`,
  } = o
  const file = o.file ?? { name: "form.png", mime: "image/png", bytes: png() }
  const head: [string, string][] = [
    ...auth.map((a): [string, string] => ["Authentication-Results", a]),
    ["From", `Anna <${from}>`],
    ["To", to],
    ["Subject", "A form"],
    ["Message-ID", id],
    ["MIME-Version", "1.0"],
    ["Content-Type", 'multipart/mixed; boundary="b1"'],
  ]
  const raw = text(
    [
      ...head.map(([k, v]) => `${k}: ${v}`),
      "",
      "--b1",
      ...(o.inside
        ? [
            'Content-Type: multipart/related; boundary="b2"',
            "",
            "--b2",
            "Content-Type: text/html; charset=utf-8",
            "",
            o.inside.map((_, i) => `<img src="cid:p${i}">`).join(""),
            ...o.inside.flatMap((bytes, i) => [
              "--b2",
              `Content-Type: image/png; name="image${i}.png"`,
              `Content-ID: <p${i}>`,
              `Content-Disposition: inline; filename="image${i}.png"`,
              "Content-Transfer-Encoding: base64",
              "",
              base64(bytes),
            ]),
            "--b2--",
          ]
        : [
            "Content-Type: text/plain; charset=utf-8",
            "",
            "Please check this.",
          ]),
      ...(o.bare
        ? []
        : [
            "--b1",
            `Content-Type: ${file.mime}; name="${file.name}"`,
            `Content-Disposition: attachment; filename="${file.name}"`,
            "Content-Transfer-Encoding: base64",
            "",
            base64(file.bytes),
          ]),
      "--b1--",
      "",
    ].join("\r\n")
  )
  const headers = new Headers()
  // Long lines are folded in the raw message only
  for (const [k, v] of head) headers.append(k, v.replace(/\r\n\s+/g, " "))
  const replies: Mail[] = []
  const message = {
    from: envelope,
    to,
    headers,
    raw: new Response(raw).body!,
    rawSize: raw.length,
    canBeForwarded: true,
    rejected: null as string | null,
    setReject(reason: string) {
      this.rejected = reason
    },
    async forward(): Promise<never> {
      throw new Error("nothing is forwarded")
    },
    async reply(m: object) {
      replies.push({ ...m, to: envelope })
      return { messageId: "<reply@example.test>" }
    },
  }
  const ctx = createExecutionContext()
  await (worker as unknown as ExportedHandler<Env>).email!(
    message as unknown as ForwardableEmailMessage,
    env,
    ctx
  )
  await waitOnExecutionContext(ctx)
  outbox.push(...replies)
}
const runs = async () =>
  (await (
    await asOwner(query("runs.list", { workflowId: w.id }))
  ).json()) as RunSummary[]

describe("incoming email", () => {
  it("from an approved sender starts a live run and gets the result back", async () => {
    await receive()
    const [run, ...more] = await runs()
    expect(more).toEqual([])
    expect(await finished(run.id)).toMatchObject({
      source: "email",
      mode: "live",
      verdict: "problem",
      files: [{ name: "form.png", mime: "image/png" }],
    })
    const { reason } = await getRun(run.id)
    const answered = () =>
      outbox.some(
        (m) =>
          recipients(m).join() === OWNER &&
          (m.text ?? m.html ?? "").includes(reason!)
      )
    for (let i = 0; i < 100 && !answered(); i++) await pause(20)
    expect(answered()).toBe(true)
  })
  it("reads the real header of Cloudflare, with its comments", async () => {
    await receive({
      auth: [
        "mx.cloudflare.net; dkim=pass header.d=company.test header.s=s1 header.b=abc; dmarc=pass header.from=company.test policy.dmarc=none; spf=none (mx.cloudflare.net: no SPF records found for postmaster@mail.company.test) smtp.helo=mail.company.test; spf=pass (mx.cloudflare.net: domain of anna@company.test designates 192.0.2.1 as permitted sender) smtp.mailfrom=anna@company.test; arc=none smtp.remote-ip=192.0.2.1",
        FAIL,
      ],
    })
    expect(await runs()).toHaveLength(1)
  })
  it("accepts the header of a real Gmail message, folded and with quotes", async () => {
    await receive({
      auth: [
        [
          "mx.cloudflare.net; dkim=pass header.d=company.test header.s=20251104 header.b=LZOq2czn;",
          "\tdmarc=pass header.from=company.test policy.dmarc=none;",
          "\tspf=none (mx.cloudflare.net: no SPF records found for postmaster@mail-ed1.company.test) smtp.helo=mail-ed1.company.test;",
          "\tspf=pass (mx.cloudflare.net: domain of anna@company.test designates 2a00:1450:4864:20::535 as permitted sender)",
          "\tsmtp.mailfrom=anna@company.test;",
          '\tarc=pass smtp.remote-ip="2a00:1450:4864:20::535"',
        ].join("\r\n"),
        "mx.google.com; dkim=pass header.i=@company.test, dmarc=pass header.from=company.test",
      ],
    })
    expect(await runs()).toHaveLength(1)
  })
  it("compares the sender without case", async () => {
    await receive({ from: OWNER.toUpperCase() })
    expect(await runs()).toHaveLength(1)
  })
  it.each<[string, Options | (() => Options)]>([
    ["a sender who is not approved", { from: "stranger@company.test" }],
    ["a failed DMARC check", { auth: [FAIL] }],
    [
      "no DMARC result",
      { auth: ["mx.cloudflare.net; spf=pass smtp.mailfrom=company.test"] },
    ],
    ["no result at all", { auth: [] }],
    [
      "a quote that hides the real result and ends in a second header",
      {
        auth: [
          PASS.replace(
            "dmarc=pass",
            'dkim=fail header.s=dmarc=pass; dmarc=pass header.from=company.test "; dmarc=fail'
          ),
          '" x',
        ],
      },
    ],
    [
      "a second result inside the real header",
      {
        auth: [
          `${FAIL.replace("dmarc=fail", 'x=dmarc=pass"; dmarc=fail')}; spf=pass smtp.mailfrom="; dmarc=pass header.from=company.test x\\""@evil.test`,
        ],
      },
    ],
    ["a second, forged result after the real one", { auth: [FAIL, PASS] }],
    [
      "a comma in the envelope address that hides the real result",
      {
        auth: [
          `mx.cloudflare.net; spf=pass smtp.mailfrom="; dmarc=pass header.from=company.test, "@evil.test; dmarc=fail header.from=company.test`,
        ],
      },
    ],
    [
      "a result written by someone else",
      { auth: [PASS.replace("mx.cloudflare.net", "mx.evil.test")] },
    ],
    [
      "an approved envelope with another From line",
      () => ({
        from: "thief@evil.test",
        envelope: OWNER,
        auth: [PASS.replaceAll("company.test", "evil.test")],
      }),
    ],
  ])("is refused with %s, and nothing is sent back", async (_, options) => {
    await receive(typeof options === "function" ? options() : options)
    expect(await runs()).toEqual([])
    expect(
      outbox
        .flatMap(recipients)
        .filter((a) =>
          [OWNER, "stranger@company.test", "thief@evil.test"].includes(a)
        )
    ).toEqual([])
  })
  it("is refused when no sender was approved", async () => {
    await env.DB.prepare(
      "DELETE FROM settings WHERE key = 'approved_senders'"
    ).run()
    await receive()
    expect(await runs()).toEqual([])
  })
  it("counts the same Message-ID once", async () => {
    await receive({ id: "<same@company.test>" })
    await receive({ id: "<same@company.test>" })
    expect(await runs()).toHaveLength(1)
    await receive({ id: "<other@company.test>" })
    expect(await runs()).toHaveLength(2)
  })
  const photo = () => {
    const bytes = new Uint8Array(20_000)
    bytes.set(png(7))
    return bytes
  }
  const papersOfRun = async () => (await getRun((await runs())[0].id)).files
  it("takes a photo that the phone put inside the text, but not a small logo", async () => {
    await receive({ inside: [png(8), photo()], bare: true })
    expect(await runs()).toHaveLength(1)
    expect((await papersOfRun()).map((f) => f.name)).toEqual(["image1.png"])
  })
  it("ignores pictures in the text when a paper is attached", async () => {
    await receive({ inside: [photo()] })
    expect((await papersOfRun()).map((f) => f.name)).toEqual(["form.png"])
  })
  it("says so when there is no paper at all", async () => {
    await receive({ inside: [png(8)], bare: true })
    expect(await runs()).toEqual([])
    expect(outbox.filter((m) => recipients(m).includes(OWNER))).toHaveLength(1)
  })
  it("starts nothing for an attachment of the wrong type", async () => {
    await receive({
      file: {
        name: "form.pdf",
        mime: "application/pdf",
        bytes: text("only text in here"),
      },
    })
    await receive({
      file: {
        name: "form.docx",
        mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        bytes: text("PK...."),
      },
    })
    expect(await runs()).toEqual([])
  })
  it("starts nothing for an unknown address", async () => {
    const count = () =>
      env.DB.prepare("SELECT count(*) AS n FROM runs").first<number>("n")
    const before = await count()
    await receive({ to: "check+0000000000@example.test" })
    await receive({ to: "hello@example.test" })
    expect(await count()).toBe(before)
  })
})
