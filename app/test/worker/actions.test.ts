import { beforeEach, describe, expect, it } from "vitest"
import type { Action, Delivery } from "../../shared/types"
import { checkWebhookAddress, setFetchForTests } from "../../worker/actions"
import { setModelForTests } from "../../worker/model"
import {
  asOwner,
  badForm,
  call,
  catchMail,
  catchWebhooks,
  delivered,
  env,
  expectError,
  formDef,
  fresh,
  goodForm,
  newWorkflow,
  page,
  recipients,
  runToEnd,
  scripted,
  setting,
  webhook,
  type Sent,
} from "./helpers"

const SECRET = btoa("a test secret of 32 bytes long!!")
beforeEach(async () => {
  await fresh()
  await setting("webhook_secret", `whsec_${SECRET}`)
  setModelForTests(scripted({ read: badForm }))
})
/** Standard Webhooks, checked with nothing but WebCrypto. */
async function verify(s: Sent) {
  const id = s.headers.get("webhook-id")!
  const time = s.headers.get("webhook-timestamp")!
  expect(Math.abs(Date.now() / 1000 - Number(time))).toBeLessThan(300)
  const bytes = (x: string) => Uint8Array.from(atob(x), (c) => c.charCodeAt(0))
  const key = await crypto.subtle.importKey(
    "raw",
    bytes(SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"]
  )
  const signatures = s.headers
    .get("webhook-signature")!
    .split(" ")
    .filter((x) => x.startsWith("v1,"))
    .map((x) => bytes(x.slice(3)))
  const good = await Promise.all(
    signatures.map((x) =>
      crypto.subtle.verify(
        "HMAC",
        key,
        x,
        new TextEncoder().encode(`${id}.${time}.${s.body}`)
      )
    )
  )
  expect(good).toContain(true)
}
async function run(action: Partial<Action> = {}) {
  const w = await newWorkflow(formDef({ actions: [webhook(action)] }))
  return delivered((await runToEnd(w.id, [{ document: "form" }])).id)
}

describe("webhook addresses", () => {
  it.each([
    "https://hooks.example.com/a?b=c",
    "https://hooks.example.com:443/a",
    "https://localhost.example.com/",
    "https://10.example.com/",
  ])("allows %s", (url) => {
    expect(checkWebhookAddress(url)).toBeNull()
  })
  it.each([
    "http://hooks.example.com/",
    "ftp://hooks.example.com/",
    "https://127.0.0.1/",
    "https://10.0.0.5/",
    "https://8.8.8.8/",
    "https://2130706433/",
    "https://0x7f.1/",
    "https://[::1]/",
    "https://[::ffff:10.0.0.1]/",
    "https://127.0.0.1./",
    "https://0177.0.0.1/",
    "https://127.1/",
    "https://user:password@hooks.example.com/",
    "https://hooks.example.com@127.0.0.1/",
    "https://127.0.0.1\\@hooks.example.com/",
    "https://\uff4cocalhost/",
    "https://127\u30020\u30020\u30021/",
    "https://a.localhost/",
    "https://localhost/",
    "https://LOCALHOST/",
    "https://localhost./",
    "https://printer.local/",
    "https://db.internal/",
    "https://db.internal./",
    "https://hooks.example.com:8443/",
    "https://hooks.example.com:80/",
    "not a url",
    "",
  ])("refuses %s", (url) => {
    expect(checkWebhookAddress(url)).toMatch(/\S/)
  })
  it("never calls a refused address, not even one that got into the database", async () => {
    const sent = catchWebhooks()
    const definition = formDef({
      actions: [webhook({ target: "https://169.254.169.254/latest" })],
    })
    await expectError(
      await asOwner("/api/workflows", { json: { definition } }),
      422
    )
    const { id } = await newWorkflow()
    await env.DB.prepare(
      "UPDATE workflow_versions SET definition = ? WHERE workflow_id = ?"
    )
      .bind(JSON.stringify(definition), id)
      .run()
    const { delivery } = await delivered(
      (await runToEnd(id, [{ document: "form" }])).id
    )
    expect(delivery).toMatchObject({ status: "failed", attempts: 1 })
    expect(sent).toEqual([])
  })
})

describe("a webhook", () => {
  it("is sent once, signed, with the result", async () => {
    const sent = catchWebhooks(() => new Response(null, { status: 204 }))
    const { run: r, delivery } = await run()
    expect(delivery).toMatchObject({
      type: "webhook",
      status: "sent",
      attempts: 1,
    })
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({
      url: "https://hooks.example.com/secret-path-123",
      method: "POST",
    })
    expect(sent[0].headers.get("Content-Type")).toContain("application/json")
    const body = JSON.parse(sent[0].body)
    expect(body).toMatchObject({
      id: sent[0].headers.get("webhook-id"),
      type: "run.finished",
      data: { runId: r.id, verdict: "problem", reason: r.reason },
    })
    expect(body.timestamp).toBeTruthy()
    expect(body.data).toHaveProperty("workflow")
    expect(body.data).toHaveProperty("values")
    await verify(sent[0])
  })
  it("keeps its id on every try and stops at the first success", async () => {
    const sent = catchWebhooks(
      (n) => new Response("", { status: n < 3 ? 500 : 200 })
    )
    const { delivery } = await run()
    expect(delivery).toMatchObject({ status: "sent", attempts: 4 })
    expect(sent).toHaveLength(4)
    expect(new Set(sent.map((s) => s.headers.get("webhook-id"))).size).toBe(1)
    expect(new Set(sent.map((s) => JSON.parse(s.body).id)).size).toBe(1)
    for (const s of sent) await verify(s)
  })
  it("fails after five tries, and the run keeps its verdict", async () => {
    const sent = catchWebhooks(() => new Response("no", { status: 503 }))
    const { run: r, delivery } = await run()
    expect(delivery).toMatchObject({ status: "failed", attempts: 5 })
    expect(sent).toHaveLength(5)
    expect(r).toMatchObject({ status: "done", verdict: "problem" })
  })
  it("counts a broken connection as a failed try", async () => {
    let n = 0
    setFetchForTests(async () => {
      if (++n === 1) throw new TypeError("connection lost")
      return new Response("ok")
    })
    expect((await run()).delivery).toMatchObject({
      status: "sent",
      attempts: 2,
    })
  })
  it("keeps the status and the first 1,000 characters of the reply, for the owner only", async () => {
    catchWebhooks(
      () => new Response(`<b>Got it</b>\u0000\n${"é".repeat(5000)}`)
    )
    const { delivery } = await run()
    expect(delivery.response).toBe("The address answered 200.")
    expect(delivery.reply).toBe(`<b>Got it</b>\n${"é".repeat(986)}`)
    expect([...delivery.reply!]).toHaveLength(1000)
  })
  it("shows no reply when there was none, and the last one after a failure", async () => {
    catchWebhooks((n) => new Response(n < 4 ? "busy" : "", { status: 503 }))
    expect((await run()).delivery).toMatchObject({
      status: "failed",
      response: "The address answered 503.",
      reply: null,
    })
    catchWebhooks(() => new Response("no such hook", { status: 404 }))
    expect((await run()).delivery.reply).toBe("no such hook")
  })
  it("counts as sent when the reply breaks off", async () => {
    let n = 0
    const body = () =>
      new ReadableStream<Uint8Array>({
        pull(c) {
          if (n++) c.error(new Error("connection lost"))
          else c.enqueue(new TextEncoder().encode("Thank y"))
        },
      })
    const sent = catchWebhooks(() => new Response(body()))
    expect((await run()).delivery).toMatchObject({
      status: "sent",
      attempts: 1,
      reply: "Thank y",
    })
    expect(sent).toHaveLength(1)
  })
  it("does not follow a redirect", async () => {
    const sent = catchWebhooks(
      () =>
        new Response(null, {
          status: 302,
          headers: { Location: "https://elsewhere.example.net/" },
        })
    )
    const { delivery } = await run()
    expect(delivery.status).toBe("failed")
    for (const s of sent)
      expect(s).toMatchObject({
        url: "https://hooks.example.com/secret-path-123",
        redirect: "manual",
      })
  })
  it("is sent only for the chosen results", async () => {
    setModelForTests(scripted({ read: goodForm }))
    const sent = catchWebhooks()
    const w = await newWorkflow(
      formDef({ actions: [webhook({ when: ["problem"] })] })
    )
    const r = await runToEnd(w.id, [{ document: "form" }])
    expect(r).toMatchObject({ verdict: "pass", deliveries: [] })
    expect(sent).toEqual([])
  })
  it("can be tried again by the owner, with the same id", async () => {
    const sent = catchWebhooks(
      (n) => new Response("", { status: n < 5 ? 500 : 200 })
    )
    const { run: r, delivery } = await run()
    expect(delivery.status).toBe("failed")
    await expectError(
      await call(`/api/deliveries/${delivery.id}/retry`, { method: "POST" }),
      401
    )
    const again = await asOwner(`/api/deliveries/${delivery.id}/retry`, {
      method: "POST",
    })
    expect(again.ok).toBe(true)
    expect((await again.json()) as Delivery).toMatchObject({ id: delivery.id })
    expect((await delivered(r.id)).delivery.status).toBe("sent")
    expect(sent).toHaveLength(6)
    expect(new Set(sent.map((s) => s.headers.get("webhook-id"))).size).toBe(1)
  })
})

describe("an email", () => {
  const mail: Partial<Action> = {
    id: "mail",
    type: "email",
    target: "boss@company.test",
    subject: "{{workflow}}: {{verdict}}",
    body: "{{reason}} See {{link}}",
  }
  it("goes to the chosen address with the blanks filled in", async () => {
    const sent = catchMail()
    const { run: r, delivery } = await run(mail)
    expect(delivery).toMatchObject({ type: "email", status: "sent" })
    expect(sent).toHaveLength(1)
    expect(recipients(sent[0])).toEqual(["boss@company.test"])
    expect(sent[0].subject).toContain("Form check")
    expect(sent[0].subject).toMatch(/problem/i)
    const body = sent[0].text ?? sent[0].html!
    expect(body).toContain(r.reason!)
    expect(body).toContain(r.id)
    expect(sent[0].subject! + body).not.toContain("{{")
  })
  it("never goes to an address printed on a paper", async () => {
    const evil = "Bcc: thief@evil.test\r\nTo: thief@evil.test {{link}}"
    setModelForTests(scripted({ read: () => page({ "form.payee": evil }) }))
    const sent = catchMail()
    const w = await newWorkflow(
      formDef({
        fields: [
          {
            name: "form.payee",
            type: "text",
            description: "who gets the money",
          },
        ],
        formula: { eq: [{ field: "form.payee" }, { const: "Acme" }] },
        actions: [webhook({ ...mail, subject: "{{reason}}" })],
      })
    )
    await delivered((await runToEnd(w.id, [{ document: "form" }])).id)
    expect(sent).toHaveLength(1)
    expect(recipients(sent[0])).toEqual(["boss@company.test"])
    expect(sent[0].subject).not.toMatch(/[\r\n]/)
  })
})
