/** Emails the way real programs build them. Written from their formats: no real message was at hand. */
import {
  createExecutionContext,
  runDurableObjectAlarm,
  waitOnExecutionContext,
} from "cloudflare:test"
import { beforeEach, describe, expect, it } from "vitest"
import type { EmailLog, Workflow } from "../../shared/types"
import { setEmailForTests } from "../../worker/actions"
import worker from "../../worker/index"
import { papersFromEmail } from "../../worker/mail-papers"
import { checkPapers } from "../../worker/papers"
import { setModelForTests } from "../../worker/model"
import {
  asOwner,
  call,
  catchMail,
  env,
  expectError,
  formDef,
  fresh,
  goodForm,
  JPG,
  newWorkflow,
  pause,
  png,
  runner,
  scripted,
  setting,
  text,
  type Mail,
  query,
} from "./helpers"
import {
  email,
  filePart,
  forwarded,
  multipart,
  textPart,
  type Part,
} from "./mail"

const big = (start: Uint8Array, size = 20_000) => {
  const bytes = new Uint8Array(size)
  bytes.set(start)
  return bytes
}
const PHOTO = big(JPG)
const LOGO = png(3)
const PDF = text("%PDF-1.7\n%pretend")
const HEIC = big(text("\0\0\0\x24ftypheic\0\0\0\0mif1heic"))
const WINMAIL = big(new Uint8Array([0x78, 0x9f, 0x3e, 0x22, 1, 0]))
const html = (n = 1) =>
  textPart(
    Array.from({ length: n }, (_, i) => `<img src="cid:c${i}">`).join(""),
    "html"
  )
const inline = (
  name: string | null,
  bytes: Uint8Array,
  mime = "image/jpeg",
  cid = "c0"
) => filePart({ name, bytes, mime, disposition: "inline", cid })

const found = async (body: Part) =>
  (await papersFromEmail(email("x@example.test", { body }).raw)).papers.map(
    (p) => [p.name, p.file.size] as const
  )
const names = async (body: Part) => (await found(body)).map(([name]) => name)

describe("papers in an email from", () => {
  it.each<[string, () => Part, string[]]>([
    [
      "Gmail on Android: a photo attached, with a type for everything",
      () =>
        multipart("mixed", [
          multipart("alternative", [textPart(), html(0)]),
          filePart({
            name: "IMG_2026.jpg",
            bytes: PHOTO,
            mime: "image/jpeg",
            cid: "f_x",
          }),
        ]),
      ["IMG_2026.jpg"],
    ],
    [
      "Gmail: a photo inside the text",
      () =>
        multipart("related", [
          multipart("alternative", [textPart(), html()]),
          inline("image.png", big(LOGO), "image/png"),
        ]),
      ["image.png"],
    ],
    [
      "an iPhone: several photos between the text",
      () =>
        multipart("mixed", [
          textPart(),
          filePart({
            name: "IMG_1.jpeg",
            bytes: PHOTO,
            mime: "image/jpeg",
            disposition: "inline",
          }),
          textPart(),
          filePart({
            name: "IMG_2.jpeg",
            bytes: PHOTO,
            mime: "image/jpeg",
            disposition: "inline",
          }),
        ]),
      ["IMG_1.jpeg", "IMG_2.jpeg"],
    ],
    [
      "Apple Mail: a PDF and a photo inside the HTML",
      () =>
        multipart("alternative", [
          textPart(),
          multipart("related", [
            html(2),
            inline("bill.pdf", PDF, "application/pdf"),
            inline("IMG_3.jpeg", PHOTO, "image/jpeg", "c1"),
          ]),
        ]),
      ["bill.pdf", "IMG_3.jpeg"],
    ],
    [
      "Apple Mail: a PDF between the text, marked inline",
      () =>
        multipart("alternative", [
          textPart(),
          multipart("mixed", [
            html(0),
            filePart({
              name: "bill.pdf",
              bytes: PDF,
              mime: "application/pdf",
              disposition: "inline",
            }),
            html(0),
          ]),
        ]),
      ["bill.pdf"],
    ],
    [
      "Outlook: a logo in the signature and a real attachment",
      () =>
        multipart("mixed", [
          multipart("related", [
            html(),
            inline("image001.png", LOGO, "image/png"),
          ]),
          filePart({ name: "form.pdf", bytes: PDF, mime: "application/pdf" }),
        ]),
      ["form.pdf"],
    ],
    [
      "Outlook: a photo pasted into the text",
      () =>
        multipart("related", [
          html(2),
          inline("image001.png", LOGO, "image/png"),
          inline("image002.jpg", PHOTO, "image/jpeg", "c1"),
        ]),
      ["image002.jpg"],
    ],
    [
      "a program that gives no name and no useful type",
      () =>
        multipart("mixed", [
          textPart(),
          filePart({ name: null, bytes: PDF, disposition: null }),
          filePart({ name: null, bytes: PHOTO }),
        ]),
      ["paper 1", "paper 2"],
    ],
    [
      "a scanner that sends only the file",
      () => filePart({ name: "scan.pdf", bytes: PDF, mime: "application/pdf" }),
      ["scan.pdf"],
    ],
    [
      "a program with a wrong type",
      () =>
        multipart("mixed", [
          textPart(),
          filePart({ name: "bill.pdf", bytes: PDF, mime: "text/plain" }),
          filePart({ name: "photo", bytes: PHOTO, mime: "application/pdf" }),
        ]),
      ["bill.pdf", "photo"],
    ],
    [
      "someone who forwards a message as an attachment",
      () =>
        multipart("mixed", [
          textPart(),
          forwarded(
            multipart("mixed", [
              textPart(),
              filePart({ name: "inner.pdf", bytes: PDF }),
            ])
          ),
        ]),
      ["inner.pdf"],
    ],
    [
      "someone who forwards it inline",
      () =>
        multipart("mixed", [
          textPart(),
          forwarded(
            multipart("mixed", [
              textPart(),
              filePart({ name: "inner.pdf", bytes: PDF }),
            ]),
            null
          ),
        ]),
      ["inner.pdf"],
    ],
    [
      "a forward of a forward, next to another paper",
      () =>
        multipart("mixed", [
          filePart({ name: "outer.pdf", bytes: PDF }),
          forwarded(
            multipart("mixed", [
              textPart(),
              forwarded(
                multipart("mixed", [
                  filePart({ name: "deep.jpg", bytes: PHOTO }),
                ])
              ),
            ])
          ),
        ]),
      ["outer.pdf", "deep.jpg"],
    ],
    [
      "a calendar, a contact card, a signature and a note of the mail program",
      () =>
        multipart("mixed", [
          filePart({ name: "form.pdf", bytes: PDF }),
          filePart({
            name: "invite.ics",
            bytes: text("BEGIN:VCALENDAR"),
            mime: "text/calendar",
          }),
          filePart({
            name: "me.vcf",
            bytes: text("BEGIN:VCARD"),
            mime: "text/vcard",
          }),
          filePart({
            name: "smime.p7s",
            bytes: big(text("x")),
            mime: "application/pkcs7-signature",
          }),
          filePart({
            name: "ATT00001.txt",
            bytes: text("sent from my phone"),
            mime: "text/plain",
          }),
        ]),
      ["form.pdf"],
    ],
    [
      "someone who forgot the paper",
      () => multipart("mixed", [textPart()]),
      [],
    ],
    [
      "someone whose only picture is a logo",
      () =>
        multipart("related", [html(), inline("logo.png", LOGO, "image/png")]),
      [],
    ],
  ])("%s", async (_, body, expected) => {
    expect(await names(body())).toEqual(expected)
  })
  it("keep every byte", async () => {
    expect(await found(filePart({ name: "a.jpg", bytes: PHOTO }))).toEqual([
      ["a.jpg", PHOTO.length],
    ])
  })
  it("that cannot be opened are refused in words", async () => {
    let body = textPart()
    for (let i = 0; i < 400; i++) body = multipart("mixed", [body])
    await expect(found(body)).rejects.toMatchObject({ code: "invalid" })
  })
})

describe("a kind that cannot be read", () => {
  it.each([
    ["IMG_1.HEIC", HEIC, "heic", /HEIC.*JPG or PDF/],
    ["winmail.dat", WINMAIL, "outlook", /Outlook.*PDF/],
    ["form.docx", text("PK\x03\x04 word"), "wrong_type", /PDF or JPG/],
    ["empty.pdf", new Uint8Array(), "wrong_type", /PDF or JPG/],
  ])("%s gets a helpful answer", async (name, bytes, code, message) => {
    // Next to a good paper too: it must not be left out silently
    const body = multipart("mixed", [
      filePart({ name: "ok.pdf", bytes: PDF }),
      filePart({ name, bytes }),
    ])
    const { papers } = await papersFromEmail(
      email("x@example.test", { body }).raw
    )
    await expect(checkPapers(formDef(), papers)).rejects.toMatchObject({
      code,
      message: expect.stringMatching(message),
    })
  })
  it("also when an iPhone puts the HEIC photo inside the text", async () => {
    expect(
      await names(
        multipart("related", [html(), inline("IMG_1.HEIC", HEIC, "image/heic")])
      )
    ).toEqual(["IMG_1.HEIC"])
  })
})

describe("the owner's list of emails", () => {
  const PROOF: [string, string][] = [
    [
      "Authentication-Results",
      "mx.cloudflare.net; dmarc=pass header.from=company.test",
    ],
  ]
  let outbox: Mail[]
  let w: Workflow
  beforeEach(async () => {
    await fresh()
    outbox = catchMail()
    setModelForTests(scripted({ read: goodForm }))
    await setting("approved_senders", '["anna@company.test"]')
    await env.DB.batch(
      ["emails", "email_counts"].map((t) => env.DB.prepare(`DELETE FROM ${t}`))
    )
    w = await newWorkflow()
  })
  const receive = async (
    o: Parameters<typeof email>[1],
    to = w.emailAddress!
  ) => {
    const ctx = createExecutionContext()
    await (worker as unknown as ExportedHandler<Env>).email!(
      email(to, { head: PROOF, ...o }),
      env,
      ctx
    )
    await waitOnExecutionContext(ctx)
  }
  const log = async () =>
    (await (await asOwner(query("emails.log"))).json()) as EmailLog
  const heic = { files: [{ name: "Private name.HEIC", bytes: HEIC }] }

  it("shows a refused email, its reason and that the reply was sent, without the file name", async () => {
    await receive(heic)
    expect(outbox).toMatchObject([
      {
        to: "anna@company.test",
        text: expect.stringMatching(/Private name\.HEIC.*JPG or PDF/s),
      },
    ])
    const { emails } = await log()
    expect(emails).toMatchObject([
      {
        workflowName: "Form check",
        runId: null,
        reason: "A photo was in the HEIC format. Send it as JPG or PDF.",
        reply: { status: "sent", attempts: 1, response: "Sent." },
      },
    ])
    expect(JSON.stringify(emails)).not.toMatch(/Private|anna/)
  })
  it("shows a run with what became of its answer", async () => {
    await receive({ files: [{ name: "a.png", bytes: png() }] })
    for (let i = 0; i < 200 && !outbox.length; i++) await pause(20)
    await pause(50)
    expect((await log()).emails).toMatchObject([
      { reason: null, runId: expect.any(String), reply: { status: "sent" } },
    ])
  })
  it("tries a failed reply again, with every try and the last fault in the list", async () => {
    let calls = 0
    setEmailForTests({
      async send() {
        if (++calls < 3)
          throw Object.assign(new Error("secret detail"), {
            code: "E_EMAIL_SENDING_NOT_READY",
          })
      },
    })
    await receive(heic)
    const [note] = (await log()).emails
    expect(note.reply).toEqual({
      status: "pending",
      attempts: 1,
      response: "The email could not be sent. (E_EMAIL_SENDING_NOT_READY)",
    })
    await runDurableObjectAlarm(runner(note.id))
    expect((await log()).emails[0].reply).toMatchObject({
      status: "pending",
      attempts: 2,
    })
    await runDurableObjectAlarm(runner(note.id))
    expect((await log()).emails[0].reply).toEqual({
      status: "sent",
      attempts: 3,
      response: "Sent.",
    })
    expect(await runDurableObjectAlarm(runner(note.id))).toBe(false)
    expect(calls).toBe(3)
  })
  it("gives up after five tries, and at once when Cloudflare will never send it", async () => {
    let code = "E_DELIVERY_FAILED"
    setEmailForTests({
      async send() {
        throw Object.assign(new Error(), { code })
      },
    })
    await receive(heic)
    const { id } = (await log()).emails[0]
    for (let i = 0; i < 4; i++)
      expect(await runDurableObjectAlarm(runner(id))).toBe(true)
    expect(await runDurableObjectAlarm(runner(id))).toBe(false)
    expect((await log()).emails[0].reply).toMatchObject({
      status: "failed",
      attempts: 5,
    })
    code = "E_RECIPIENT_PLAN_RESTRICTED"
    await receive(heic)
    expect((await log()).emails[0].reply).toMatchObject({
      status: "failed",
      attempts: 1,
      response: expect.stringMatching(/verified/),
    })
  })
  it("keeps the last 50", async () => {
    await env.DB.prepare(
      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 60)
       INSERT INTO emails (id, workflow_id, reason, created_at) SELECT 'old' || i, ?, 'Old.', '2026-01-01' FROM n`
    )
      .bind(w.id)
      .run()
    await receive(heic)
    const { emails } = await log()
    expect(emails).toHaveLength(50)
    expect(emails[0].reason).toMatch(/HEIC/)
  })
  it("only counts strangers and wrong addresses, and leaves automatic messages alone", async () => {
    await receive({ from: "stranger@company.test" })
    await receive({ from: "stranger@company.test" })
    await receive({ head: [] })
    await receive({}, "check+00@example.test")
    await receive({ head: [...PROOF, ["Auto-Submitted", "auto-replied"]] })
    const { emails, refused } = await log()
    expect(emails).toMatchObject([
      { reason: expect.stringMatching(/automatic/), reply: null },
    ])
    expect(refused.map((r) => [r.reason, r.count]).sort()).toEqual([
      ["No workflow has this address.", 1],
      ["Nobody proved who sent it (DMARC).", 1],
      ["The sender is not approved.", 2],
    ])
    expect(outbox).toEqual([])
  })
  it("is only for the owner, like the settings", async () => {
    await receive(heic)
    expect(await (await call(query("emails.log"))).json()).toEqual({
      emails: [],
      refused: [],
    })
    await expectError(await call(query("settings.get")), 401)
  })
})
