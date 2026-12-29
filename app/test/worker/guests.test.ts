/// <reference types="vite/client" />
import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test"
import { beforeEach, describe, expect, it } from "vitest"
import type {
  Analytics,
  ChatReply,
  EmailLog,
  RunSummary,
  TestCase,
  Workflow,
  WorkflowSummary,
} from "../../shared/types"
import signedForm from "../../public/samples/leave-signed.png?inline"
import { expireGuests } from "../../worker/expire"
import worker from "../../worker/index"
import {
  GUEST_LIMITS,
  modelOf,
  NEURONS,
  reserveForGuest,
} from "../../worker/limits"
import { ModelError, setModelForTests } from "../../worker/model"
import { email as plainEmail } from "./mail"
import {
  asOwner,
  badForm,
  call,
  catchMail,
  catchWebhooks,
  delivered,
  env,
  expectError,
  finished,
  formDef,
  fresh,
  goodForm,
  newKey,
  newWorkflow,
  pause,
  png,
  runToEnd,
  scripted,
  uploadForm,
  webhook,
  type Mail,
  type Upload,
} from "./helpers"

const FREE = "The free plan is used up for now. Please try again tomorrow."
const MINE: Upload = { bytes: png(77), name: "mine.png", document: "form" }
const SAMPLE: Upload = {
  bytes: new Uint8Array(Buffer.from(signedForm.split(",")[1], "base64")),
  name: "leave-signed.png",
  document: "form",
}
const json = async <T>(r: Response | Promise<Response>) =>
  (await (await r).json()) as T

let ips = 0
/** A browser that keeps its cookie, each in a network of its own. */
function browser(ip = `198.18.${++ips >> 8}.${ips & 255}`) {
  let cookie: string | undefined
  const send = async (path: string, init: Parameters<typeof call>[1] = {}) => {
    const r = await call(path, { ip, cookie, ...init })
    cookie = r.headers.get("Set-Cookie")?.split(";")[0] ?? cookie
    return r
  }
  const upload = (id: string, files = [MINE], mode = "live") =>
    send(`/api/workflows/${id}/runs`, {
      method: "POST",
      body: uploadForm(files, { mode }),
    })
  return {
    send,
    upload,
    cookie: () => cookie,
    forget: () => (cookie = undefined),
    async make(definition = formDef(), live = true) {
      const r = await send("/api/workflows", { json: { definition } })
      expect(r.status, await r.clone().text()).toBe(201)
      const made = (await r.json()) as Workflow
      if (live)
        await send(`/api/workflows/${made.id}/status`, {
          json: { status: "live" },
        })
      return made
    },
    async run(id: string, files = [MINE], mode = "live") {
      const r = await upload(id, files, mode)
      expect(r.status, await r.clone().text()).toBe(202)
      return finished(((await r.json()) as RunSummary).id)
    },
  }
}
type Browser = ReturnType<typeof browser>
const runsOf = (who: Browser, id: string) =>
  json<RunSummary[]>(who.send(`/api/workflows/${id}/runs`))

let outbox: Mail[]
beforeEach(async () => {
  await fresh()
  outbox = catchMail()
  setModelForTests(scripted({ read: badForm }))
})

describe("a guest", () => {
  it("makes a workflow, checks a paper, corrects it and sees the numbers, all without a login", async () => {
    const anna = browser()
    expect(anna.cookie()).toBeUndefined()
    const w = await anna.make()
    expect(w).toMatchObject({ madeBy: "visitor", canEdit: true })
    expect(Date.parse(w.expiresAt!) - Date.parse(w.createdAt)).toBe(86_400_000)
    const run = await anna.run(w.id)
    expect(run).toMatchObject({ mode: "live", verdict: "problem" })
    expect(
      await json(anna.send(`/api/workflows/${w.id}/analytics`))
    ).toMatchObject({ live: { total: 1, problem: 1 } })
    expect((await anna.send(run.files[0].pages[0].url)).status).toBe(200)
    expect(
      (await anna.send(`/api/runs/${run.id}/explain`, { method: "POST" }))
        .status
    ).toBe(200)
    expect(
      await json(
        anna.send(`/api/runs/${run.id}/review`, {
          json: { verdict: "pass", note: "" },
        })
      )
    ).toMatchObject({ review: { verdict: "pass" }, canEdit: true })
  })
  it("gets a safe cookie on the first write only, and the server keeps only its hash", async () => {
    const r = await call("/api/workflows")
    expect(r.headers.get("Set-Cookie")).toBeNull()
    const made = await call("/api/workflows", {
      json: { definition: formDef() },
      ip: "198.19.0.1",
    })
    const set = made.headers.get("Set-Cookie")!
    for (const part of [
      /HttpOnly/i,
      /Secure/i,
      /SameSite=Lax/i,
      /Max-Age=86400/i,
    ])
      expect(set).toMatch(part)
    const id = set.split(";")[0].split("=")[1]
    expect(id).toMatch(/^[\w-]{43}$/)
    const { results } = await env.DB.prepare("SELECT * FROM workflows").all()
    expect(JSON.stringify(results)).not.toContain(id)
    expect(await made.text()).not.toMatch(/[0-9a-f]{64}/)
  })
  it("adds, runs and deletes tests", async () => {
    const anna = browser()
    const w = await anna.make()
    const test = await json<TestCase>(
      anna.send(`/api/workflows/${w.id}/tests`, {
        method: "POST",
        body: uploadForm([MINE], { name: "Mine", expected: "problem" }),
      })
    )
    const [run] = await json<RunSummary[]>(
      anna.send(`/api/workflows/${w.id}/tests/run`, { method: "POST" })
    )
    await finished(run.id)
    expect(
      (await json<Analytics>(anna.send(`/api/workflows/${w.id}/analytics`)))
        .tests
    ).toMatchObject({ total: 1, right: 1 })
    expect(
      (await anna.send(`/api/tests/${test.id}`, { method: "DELETE" })).status
    ).toBe(204)
  })
})

describe("another guest", () => {
  it("finds nothing of a run on any route, not even the maker of the workflow", async () => {
    const [anna, ben] = [browser(), browser()]
    const w = await ben.make()
    await ben.make() // so that both have an identity
    const next = await anna.make(formDef({ name: "Second" }))
    expect(next.id).toBeTruthy()
    const run = await anna.run(w.id)
    const image = run.files[0].pages[0].url
    const requests: [string, Parameters<typeof call>[1]?][] = [
      [`/api/runs/${run.id}`],
      [image],
      [`/api/runs/${run.id}/explain`, { method: "POST" }],
      [`/api/runs/${run.id}/review`, { json: { verdict: "pass", note: "" } }],
    ]
    for (const who of [ben, browser()]) {
      for (const [path, init] of requests)
        await expectError(await who.send(path, init), 404)
      for (const path of [
        "/api/runs",
        "/api/runs?guests=1",
        `/api/workflows/${w.id}/runs`,
        `/api/workflows/${w.id}/runs?guests=1`,
      ])
        expect(await (await who.send(path)).text()).not.toContain(run.id)
      expect(
        await json(who.send(`/api/workflows/${w.id}/analytics`))
      ).toMatchObject({
        live: { total: 0 },
        topReasons: [],
        waitingForReview: 0,
      })
      expect(
        (await json<WorkflowSummary[]>(who.send("/api/workflows"))).find(
          (x) => x.id === w.id
        )!.counts.total
      ).toBe(0)
    }
    expect((await anna.send(image)).status).toBe(200)
    expect(await runsOf(anna, w.id)).toHaveLength(1)
  })
  it("sees the workflow and may use it, but not change it or see its test papers", async () => {
    const [anna, ben] = [browser(), browser()]
    const w = await anna.make()
    const test = await json<TestCase>(
      anna.send(`/api/workflows/${w.id}/tests`, {
        method: "POST",
        body: uploadForm([MINE], { name: "Secret name", expected: "pass" }),
      })
    )
    expect(await json(ben.send(`/api/workflows/${w.id}`))).toMatchObject({
      madeBy: "visitor",
      canEdit: false,
    })
    expect(await json(ben.send(`/api/workflows/${w.id}/tests`))).toEqual([])
    const at = `/api/workflows/${w.id}`
    const say = [{ role: "user", content: "hi" }]
    const refused: [string, Parameters<typeof call>[1], number][] = [
      [at, { method: "PUT", json: { definition: formDef() } }, 403],
      [at, { method: "DELETE" }, 403],
      [`${at}/status`, { json: { status: "paused" } }, 403],
      [`${at}/tests`, { method: "POST", body: uploadForm([MINE], {}) }, 403],
      [`${at}/tests/run`, { method: "POST" }, 403],
      ["/api/chat", { json: { messages: say, workflowId: w.id } }, 403],
      [`/api/tests/${test.id}`, { method: "DELETE" }, 404],
      [`/api/tests/${test.id}/run`, { method: "POST" }, 404],
      [`/api/files/${test.files[0].id}/1`, {}, 404],
    ]
    for (const [path, init, status] of refused)
      await expectError(await ben.send(path, init), status)
    expect(await ben.run(w.id)).toMatchObject({ mode: "live" })
    // Paused, only its maker can still test it
    await anna.send(`${at}/status`, { json: { status: "paused" } })
    await expectError(await ben.upload(w.id, [MINE], "test"), 409)
    expect(await anna.run(w.id, [MINE], "test")).toBeTruthy()
  })
  it("never gets the first run of somebody else for the same request key", async () => {
    const [anna, ben] = [browser(), browser()]
    const w = await anna.make()
    const send = async (who: Browser) =>
      (
        await json<RunSummary>(
          who.send(`/api/workflows/${w.id}/runs`, {
            method: "POST",
            body: uploadForm([MINE], { mode: "live" }),
            headers: { "Idempotency-Key": "same" },
          })
        )
      ).id
    const first = await send(anna)
    expect(await send(anna)).toBe(first)
    expect(await send(ben)).not.toBe(first)
  })
  it("cannot reach the papers through a chain", async () => {
    const [anna, ben] = [browser(), browser()]
    const second = await ben.make(formDef({ name: "Second" }))
    const start = {
      id: "n",
      when: ["problem" as const],
      type: "workflow" as const,
      target: second.id,
    }
    await expectError(
      await anna.send("/api/workflows", {
        json: { definition: formDef({ actions: [start] }) },
      }),
      422
    )
    const first = await ben.make(formDef({ actions: [start] }))
    const { run } = await delivered((await anna.run(first.id)).id)
    expect(run.deliveries).toMatchObject([{ status: "sent" }])
    const [followed] = await runsOf(anna, second.id)
    await finished(followed.id)
    expect(await runsOf(ben, second.id)).toEqual([])
    await expectError(await ben.send(`/api/runs/${followed.id}`), 404)
    expect(await json(anna.send(`/api/runs/${run.id}`))).toMatchObject({
      started: [{ id: followed.id }],
    })
    await expectError(
      await ben.send(`/api/deliveries/${run.deliveries[0].id}/retry`, {
        method: "POST",
      }),
      404
    )
  })
})

describe("the workflows of the owner", () => {
  it("take the papers of a guest as a private test that sends nothing", async () => {
    const hooks = catchWebhooks()
    const w = await newWorkflow(formDef({ actions: [webhook()] }), "live", true)
    const [anna, ben] = [browser(), browser()]
    const run = await anna.run(w.id, [MINE], "live")
    expect(run).toMatchObject({
      mode: "test",
      deliveries: [{ status: "skipped_test" }],
    })
    const seen = await (await anna.send(`/api/runs/${run.id}`)).text()
    expect(seen).not.toContain("secret-path-123")
    await expectError(await ben.send(`/api/runs/${run.id}`), 404)
    expect(hooks).toEqual([])
    // Sample papers are public, as before
    const sample = await anna.run(w.id, [SAMPLE])
    expect((await ben.send(`/api/runs/${sample.id}`)).status).toBe(200)
    const at = `/api/workflows/${w.id}`
    await expectError(await anna.send(at, { method: "DELETE" }), 403)
    await expectError(
      await anna.send(at, { method: "PUT", json: { definition: formDef() } }),
      403
    )
    await expectError(await anna.upload((await newWorkflow()).id, [MINE]), 404)
  })
  it("keep their own lists and numbers free of guests, who are one filter away", async () => {
    const w = await newWorkflow(formDef(), "live", true)
    const own = await runToEnd(w.id, [MINE])
    const anna = browser()
    const theirs = await anna.run(w.id)
    const made = await anna.make()
    const inMade = await anna.run(made.id)
    const ids = async (path: string) =>
      (await json<RunSummary[]>(asOwner(path))).map((r) => r.id)
    const all = await ids("/api/runs")
    expect(all).toContain(own.id)
    for (const r of [theirs, inMade]) expect(all).not.toContain(r.id)
    expect(await ids(`/api/workflows/${w.id}/runs`)).toEqual([own.id])
    expect(await ids(`/api/workflows/${w.id}/runs?guests=1`)).toEqual([
      theirs.id,
    ])
    expect(await ids(`/api/workflows/${made.id}/runs`)).toEqual([inMade.id])
    expect(await ids("/api/runs?guests=1")).toEqual(
      expect.arrayContaining([theirs.id, inMade.id])
    )
    const list = await json<WorkflowSummary[]>(asOwner("/api/workflows"))
    expect(list.find((x) => x.id === made.id)).toMatchObject({
      madeBy: "visitor",
      canEdit: true,
      counts: { total: 1 },
    })
    expect(list.find((x) => x.id === w.id)).toMatchObject({
      madeBy: "owner",
      counts: { total: 1 },
    })
    expect(
      (await asOwner(`/api/workflows/${made.id}`, { method: "DELETE" })).status
    ).toBe(204)
  })
})

describe("sending", () => {
  it("emails and webhooks is refused, and the chat leaves them out", async () => {
    const anna = browser()
    const mail = {
      id: "m",
      when: ["pass" as const],
      type: "email" as const,
      target: "victim@company.test",
    }
    for (const action of [webhook(), mail])
      expect(
        (
          await expectError(
            await anna.send("/api/workflows", {
              json: { definition: formDef({ actions: [action] }) },
            }),
            403
          )
        ).code
      ).toBe("not_in_demo")
    const made = await anna.make()
    // Nor does the owner turn it on by mistake
    await expectError(
      await asOwner(`/api/workflows/${made.id}`, {
        method: "PUT",
        json: { definition: formDef({ actions: [mail] }) },
      }),
      403
    )
    setModelForTests(
      scripted({
        chat: () => ({
          kind: "draft",
          message: "Here it is.",
          draft: formDef({ actions: [mail] }),
        }),
      })
    )
    const reply = await json<ChatReply>(
      anna.send("/api/chat", {
        json: {
          messages: [{ role: "user", content: "Email victim@company.test" }],
        },
      })
    )
    expect(reply.draft!.actions).toEqual([])
    expect(reply.message).toMatch(/left out/)
  })
  it("a guest workflow cannot be marked public", async () => {
    const anna = browser()
    const w = await anna.make()
    await expectError(
      await anna.send(`/api/workflows/${w.id}/status`, {
        json: { status: "live", public: true },
      }),
      403
    )
  })
})

describe("the key of a guest", () => {
  const post = (id: string, key: string, ip = "198.18.200.1") =>
    call(`/workflows/${id}/run`, {
      method: "POST",
      body: uploadForm([MINE]),
      headers: { Authorization: `Bearer ${key}` },
      ip,
    })
  it("runs papers that only this guest and the owner see", async () => {
    const [anna, ben] = [browser(), browser()]
    const w = await newWorkflow(formDef({ actions: [webhook()] }), "live", true)
    const hooks = catchWebhooks()
    const key = async (who: Browser) =>
      (
        await json<{ key: string }>(
          who.send(`/api/workflows/${w.id}/key`, { method: "POST" })
        )
      ).key
    const [hers, his] = [await key(anna), await key(ben)]
    const { runId } = await json<{ runId: string }>(post(w.id, hers))
    const run = await finished(runId)
    expect(run).toMatchObject({ source: "api", mode: "test" })
    const read = (k: string) =>
      call(`/api/runs/${runId}`, { headers: { Authorization: `Bearer ${k}` } })
    expect((await read(hers)).status).toBe(200)
    await expectError(await read(his), 404)
    await expectError(await ben.send(`/api/runs/${runId}`), 404)
    expect((await anna.send(`/api/runs/${runId}`)).status).toBe(200)
    expect(hooks).toEqual([])
    // The key of the owner is another one, still works, and does not open runs of guests
    const owners = await newKey(w.id)
    expect((await post(w.id, owners)).status).toBe(200)
    await expectError(await read(owners), 404)
    expect((await post(w.id, hers)).status).toBe(200)
    // It opens no other workflow
    const other = await newWorkflow(formDef(), "live", true)
    await expectError(await post(other.id, hers), 401)
    // And ends when the workflow stops being public
    await asOwner(`/api/workflows/${w.id}/status`, {
      json: { status: "live", public: false },
    })
    await expectError(await post(w.id, hers), 401)
  })
  it("works on workflows of guests, inside the same limits", async () => {
    const anna = browser()
    const w = await anna.make()
    const { key } = await json<{ key: string }>(
      anna.send(`/api/workflows/${w.id}/key`, { method: "POST" })
    )
    let last = 0
    for (let i = 0; i <= GUEST_LIMITS.pages.guest; i++)
      last = (await post(w.id, key, `198.18.201.${i}`)).status
    expect(last).toBe(429)
  })
})

describe("the email address of a guest", () => {
  const receive = async (to: string, o: Parameters<typeof plainEmail>[1]) => {
    const ctx = createExecutionContext()
    await (worker as unknown as ExportedHandler<Env>).email!(
      plainEmail(to, o),
      env,
      ctx
    )
    await waitOnExecutionContext(ctx)
  }
  const ask = async (who: Browser, id: string) =>
    (
      await json<Workflow>(
        who.send(`/api/workflows/${id}/address`, { method: "POST" })
      )
    ).emailAddress!
  it("takes papers from anybody, shows the run in that browser and answers nobody", async () => {
    const [anna, ben] = [browser(), browser()]
    const w = await newWorkflow(formDef(), "live", true)
    const [hers, his] = [await ask(anna, w.id), await ask(ben, w.id)]
    expect(hers).toMatch(/^check\+[0-9a-f]{32}@example\.test$/)
    expect(new Set([hers, his, w.emailAddress]).size).toBe(3)
    expect(await ask(anna, w.id)).toBe(hers)
    expect(
      (await json<Workflow>(anna.send(`/api/workflows/${w.id}`))).emailAddress
    ).toBe(hers)
    await receive(hers, {
      from: "someone@anywhere.test",
      files: [{ name: "mine.png", bytes: png(5) }],
    })
    const [run] = await runsOf(anna, w.id)
    expect(await finished(run.id)).toMatchObject({
      source: "email",
      mode: "test",
      deliveries: [],
    })
    await pause(50)
    expect(outbox).toEqual([])
    await expectError(await ben.send(`/api/runs/${run.id}`), 404)
    expect(await runsOf(ben, w.id)).toEqual([])
    const tables = await env.DB.batch(
      ["emails", "runs", "email_counts"].map((t) =>
        env.DB.prepare(`SELECT * FROM ${t}`)
      )
    )
    expect(JSON.stringify(tables.map((t) => t.results))).not.toContain(
      "someone@"
    )
    expect(await json<EmailLog>(anna.send("/api/emails"))).toMatchObject({
      emails: [{ runId: run.id, reason: null, reply: null }],
      refused: [],
    })
    expect(await json<EmailLog>(ben.send("/api/emails"))).toMatchObject({
      emails: [],
    })
    expect(
      (await json<EmailLog>(asOwner("/api/emails"))).emails.filter(
        (e) => e.runId === run.id
      )
    ).toEqual([])
  })
  it("says in the app why papers were refused", async () => {
    const anna = browser()
    const w = await anna.make()
    const to = await ask(anna, w.id)
    await receive(to, { files: [] })
    await anna.send(`/api/workflows/${w.id}/status`, {
      json: { status: "paused" },
    })
    await receive(to, { files: [{ name: "a.png", bytes: png() }] })
    const { emails } = await json<EmailLog>(anna.send("/api/emails"))
    expect(emails.map((e) => e.reason)).toEqual([
      "The workflow was not live.",
      "No paper was found in the email. Attach a PDF or a photo.",
    ])
    expect(outbox).toEqual([])
    for (let i = 0; i < 12; i++) await receive(to, { files: [] })
    expect(
      (await json<EmailLog>(anna.send("/api/emails"))).emails
    ).toHaveLength(10)
  })
  it("stops at the limits before the model is asked", async () => {
    const model = scripted({ read: goodForm })
    setModelForTests(model)
    const anna = browser()
    const w = await anna.make()
    const to = await ask(anna, w.id)
    const files = Array.from(
      { length: GUEST_LIMITS.pages.guest + 1 },
      (_, i) => ({
        name: `${i}.png`,
        bytes: png(i + 1),
      })
    )
    await receive(to, { files })
    expect(model.calls).toEqual([])
    expect(await runsOf(anna, w.id)).toEqual([])
    expect(
      (await json<EmailLog>(anna.send("/api/emails"))).emails[0].reason
    ).toBe(FREE)
  })
})

describe("the free plan", () => {
  const by = (name: string, network = name) => ({ guest: name, network })
  it("holds when many requests come at the same moment", async () => {
    const [anna, ip] = [browser(), "198.18.210.1"]
    const w = await anna.make()
    // More networks than one, because five runs a minute is another limit
    const cookie = anna.cookie()
    const answers = await Promise.all(
      Array.from({ length: 14 }, (_, i) =>
        call(`/api/workflows/${w.id}/runs`, {
          method: "POST",
          body: uploadForm([{ ...MINE, bytes: png(i) }], { mode: "test" }),
          ip: `${ip}${i}`,
          cookie,
        })
      )
    )
    const ok = answers.filter((r) => r.status === 202)
    expect(ok).toHaveLength(GUEST_LIMITS.pages.guest)
    const { code, message } = await expectError(
      answers.find((r) => r.status !== 202)!,
      429
    )
    expect([code, message]).toEqual(["daily_limit", FREE])
  })
  it("counts the network when cookies are cleared, and everybody together", async () => {
    const { pages } = GUEST_LIMITS
    const tries = (n: number, who: (i: number) => ReturnType<typeof by>) =>
      Promise.allSettled(
        Array.from({ length: n }, (_, i) =>
          reserveForGuest(env, "pages", 1, who(i))
        )
      ).then((all) => all.filter((r) => r.status === "fulfilled").length)
    expect(await tries(30, (i) => by(`fresh ${i}`, "one network"))).toBe(
      pages.network
    )
    expect(await tries(30, (i) => by(`other ${i}`))).toBe(
      pages.all - pages.network
    )
    // Nothing was counted for those that were refused
    const used = await env.DB.prepare(
      "SELECT used FROM day_use WHERE who = 'guests' AND kind = 'pages'"
    ).first("used")
    expect(used).toBe(pages.all)
  })
  it("sees through cleared cookies on the real routes", async () => {
    const say = {
      json: { messages: [{ role: "user", content: "A rule" }] },
    }
    setModelForTests(
      scripted({
        chat: () => ({ kind: "question", message: "?", draft: null }),
      })
    )
    const anna = browser()
    let right = 0
    for (let i = 0; i < GUEST_LIMITS.requests.network + 3; i++) {
      anna.forget()
      if ((await anna.send("/api/chat", say)).status === 200) right++
    }
    expect(right).toBe(GUEST_LIMITS.requests.network)
    expect(
      (await expectError(await anna.send("/api/chat", say), 429)).message
    ).toBe(FREE)
    expect((await asOwner("/api/chat", say)).status).toBe(200)
  })
  it("leaves pages for the owner", async () => {
    const all = Number(env.PAGES_PER_DAY)
    expect(GUEST_LIMITS.pages.all).toBeLessThan(all)
    await env.DB.prepare(
      "INSERT INTO day_use VALUES (date('now'), 'pages', 'guests', ?)"
    )
      .bind(GUEST_LIMITS.pages.all)
      .run()
    const anna = browser()
    const w = await anna.make()
    await expectError(await anna.upload(w.id), 429)
    expect(await runToEnd((await newWorkflow()).id, [MINE])).toMatchObject({
      status: "done",
    })
  })
  it("never tells a visitor a number", async () => {
    await env.DB.prepare(
      "INSERT INTO usage (day, pages) VALUES (date('now'), 40)"
    ).run()
    const anna = browser()
    const w = await anna.make()
    expect((await expectError(await anna.upload(w.id), 429)).message).toBe(FREE)
    expect(await json(anna.send("/api/session"))).toEqual({
      owner: false,
      pagesLeft: null,
    })
  })
  it("refuses very long chats and rules", async () => {
    const anna = browser()
    const content = "x".repeat(7_000)
    await expectError(
      await anna.send("/api/chat", {
        json: { messages: [1, 2].map(() => ({ role: "user", content })) },
      }),
      413
    )
    await expectError(
      await anna.send("/api/workflows", {
        json: { definition: formDef({ sentence: "x".repeat(33_000) }) },
      }),
      413
    )
  })

  describe("counts what the AI model took", () => {
    const request = {
      prompt: "x".repeat(300),
      images: [],
      schema: {},
      maxTokens: 500,
      tag: "chat",
    }
    const used = async (who: string) =>
      (await env.DB.prepare(
        "SELECT used FROM day_use WHERE kind = 'neurons' AND who = ?"
      )
        .bind(who)
        .first<number>("used")) ?? 0
    const answers = (usage?: { input: number; output: number }) =>
      setModelForTests({
        complete: async () => ({ text: "{}", finish: "stop", usage }),
      })
    it("from the usage in the reply, for guests and the owner in one total", async () => {
      answers({ input: 1_000_000 / 100, output: 1_000_000 / 1000 })
      await modelOf(env, by("a")).complete(request)
      const one = 409.09 + 290.909
      expect(await used("guests")).toBeCloseTo(one, 1)
      await modelOf(env, null).complete(request)
      expect(await used("everyone")).toBeCloseTo(2 * one, 1)
      expect(await used("guests")).toBeCloseTo(one, 1)
    })
    it("and keeps the guess when there is none, also after a failure", async () => {
      answers()
      await modelOf(env, by("a")).complete(request)
      const guess = await used("guests")
      expect(guess).toBeGreaterThan(100)
      setModelForTests({
        complete: async () => {
          throw new ModelError("timeout")
        },
      })
      await expect(modelOf(env, by("a")).complete(request)).rejects.toThrow()
      expect(await used("guests")).toBeCloseTo(2 * guess, 3)
      setModelForTests({
        complete: async () => {
          throw new ModelError("failed", {
            usage: { prompt_tokens: 1000, completion_tokens: 0 },
          })
        },
      })
      await expect(modelOf(env, by("a")).complete(request)).rejects.toThrow()
      expect(await used("guests")).toBeCloseTo(2 * guess + 40.909, 1)
    })
    it("and stops guests first, then everybody, also in parallel", async () => {
      let calls = 0
      setModelForTests({
        complete: async () => (calls++, { text: "{}", finish: "stop" }),
      })
      await modelOf(env, by("a")).complete(request)
      const guess = await used("guests")
      await env.DB.prepare(
        "UPDATE day_use SET used = ? WHERE kind = 'neurons' AND who = 'guests'"
      )
        .bind(NEURONS.guests - 3.5 * guess)
        .run()
      calls = 0
      const all = await Promise.allSettled(
        Array.from({ length: 10 }, (_, i) =>
          modelOf(env, by(`g${i}`)).complete(request)
        )
      )
      expect(calls).toBe(3)
      expect(
        (all.find((r) => r.status === "rejected") as PromiseRejectedResult)
          .reason.message
      ).toBe(FREE)
      await modelOf(env, null).complete(request)
      await env.DB.prepare(
        "UPDATE day_use SET used = ? WHERE kind = 'neurons' AND who = 'everyone'"
      )
        .bind(NEURONS.everyone)
        .run()
      await expect(modelOf(env, null).complete(request)).rejects.toMatchObject({
        code: "daily_limit",
      })
    })
    it("and stops a run in the middle with plain words", async () => {
      const anna = browser()
      const w = await anna.make()
      await env.DB.prepare(
        "INSERT INTO day_use VALUES (date('now'), 'neurons', 'guests', ?)"
      )
        .bind(NEURONS.guests)
        .run()
      expect(await anna.run(w.id)).toMatchObject({
        status: "failed",
        verdict: null,
        error: FREE,
      })
    })
  })
})

describe("after 24 hours", () => {
  const HOUR = 3_600_000
  const objects = async () =>
    (await env.FILES.list()).objects.map((o) => o.key).sort()
  it("everything of a guest is gone, in the database and in R2, and nothing of the owner", async () => {
    await expireGuests(env, Date.now() + 1000 * HOUR)
    const w = await newWorkflow(formDef(), "live", true)
    const own = await runToEnd(w.id, [MINE])
    const before = await objects()
    const anna = browser()
    const made = await anna.make()
    const [one, two] = [await anna.run(made.id), await anna.run(w.id)]
    await anna.send(`/api/workflows/${made.id}/tests`, {
      method: "POST",
      body: uploadForm([MINE], { name: "T", expected: "pass" }),
    })
    for (const what of ["key", "address"])
      await anna.send(`/api/workflows/${w.id}/${what}`, { method: "POST" })
    expect((await objects()).length).toBe(before.length + 5)

    await expireGuests(env, Date.now() + 23 * HOUR)
    expect((await anna.send(`/api/runs/${one.id}`)).status).toBe(200)

    await worker.scheduled({} as ScheduledController, env)
    expect((await objects()).length).toBe(before.length + 5)
    await expireGuests(env, Date.now() + 24 * HOUR + 1000)
    expect(await objects()).toEqual(before)
    for (const path of [
      `/api/runs/${one.id}`,
      `/api/runs/${two.id}`,
      `/api/workflows/${made.id}`,
    ])
      await expectError(await anna.send(path), 404)
    const left = await env.DB.batch<{ n: number }>(
      [
        "workflows WHERE guest IS NOT NULL",
        "runs WHERE guest IS NOT NULL OR counted IS NOT NULL",
        "guest_access",
        "trash",
      ].map((t) => env.DB.prepare(`SELECT count(*) AS n FROM ${t}`))
    )
    expect(left.map((r) => r.results[0].n)).toEqual([0, 0, 0, 0])
    expect((await asOwner(own.files[0].pages[0].url)).status).toBe(200)
  })
  it("a file that R2 could not delete is deleted the next time", async () => {
    await expireGuests(env, Date.now() + 1000 * HOUR)
    const before = await objects()
    const anna = browser()
    await anna.run((await anna.make()).id)
    const broken = {
      DB: env.DB,
      FILES: {
        delete: async () => {
          throw new Error("storage is down")
        },
      },
    } as unknown as Env
    const later = Date.now() + 25 * HOUR
    await expect(expireGuests(broken, later)).rejects.toThrow()
    expect((await objects()).length).toBeGreaterThan(before.length)
    await expireGuests(env, later)
    expect(await objects()).toEqual(before)
  })
  it("a paper without a run is deleted too", async () => {
    await env.DB.prepare(
      "INSERT INTO files (id, sha256, name, mime, size, created_at) VALUES ('lost-paper-1', '', '', '', 1, '2020-01-01')"
    ).run()
    await env.FILES.put("papers/lost-paper-1", png())
    await env.FILES.put("pages/lost-paper-1/1", png())
    await expireGuests(env)
    expect((await objects()).filter((k) => k.includes("lost-paper"))).toEqual(
      []
    )
  })
})
