/// <reference types="vite/client" />
import { beforeEach, describe, expect, it } from "vitest"
import type {
  Analytics,
  RunDetail,
  RunSummary,
  Session,
  TestCase,
  Workflow,
  WorkflowSummary,
} from "../../shared/types"
import overBalance from "../../public/samples/leave-over-balance.png?inline"
import signedForm from "../../public/samples/leave-signed.png?inline"
import samples from "../../seed/samples.json"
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
  finished,
  formDef,
  fresh,
  getRun,
  goodForm,
  newKey,
  newWorkflow,
  png,
  runToEnd,
  scripted,
  today,
  upload,
  uploadForm,
  webhook,
  type Upload,
  mutate,
  query,
} from "./helpers"

const load = (url: string) =>
  new Uint8Array(Buffer.from(url.slice(url.indexOf(",") + 1), "base64"))
const SAMPLE: Upload = {
  bytes: load(signedForm),
  name: "leave-signed.png",
  document: "form",
}
const OTHER_SAMPLE: Upload = {
  bytes: load(overBalance),
  name: "leave-over-balance.png",
  document: "form",
}
const PRIVATE: Upload = {
  bytes: png(5),
  name: "my-secret-letter.png",
  document: "form",
}
const json = async <T>(r: Response | Promise<Response>) =>
  (await (await r).json()) as T
let visitors = 0
const newIp = () => `203.0.113.${++visitors}`

const makePublic = async (
  definition = formDef(),
  status: "draft" | "live" | "paused" = "live"
) => (await newWorkflow(definition, status, true)).id
const visit = (
  id: string,
  files: Upload[],
  extra: Record<string, string> = { mode: "test" },
  ip = newIp(),
  headers = {}
) =>
  call(`/api/workflows/${id}/runs`, {
    method: "POST",
    body: uploadForm(files, extra),
    ip,
    headers,
  })
const saveTest = async (id: string, name: string, files: Upload[]) =>
  json<TestCase>(
    asOwner(`/api/workflows/${id}/tests`, {
      method: "POST",
      body: uploadForm(files, { name, expected: "pass" }),
    })
  )
const list = (path: string) => json<RunSummary[]>(call(path))

beforeEach(async () => {
  await fresh()
  setModelForTests(scripted({ read: goodForm }))
})

describe("the public mark", () => {
  it("is off unless the owner sets it, and stays when only the status changes", async () => {
    const w = await newWorkflow()
    expect(w.public).toBe(false)
    const set = (body: object) =>
      json<Workflow>(
        asOwner(...mutate("workflows.setStatus", { id: w.id, ...body }))
      )
    expect(await set({ status: "live", public: true })).toMatchObject({
      public: true,
    })
    expect(await set({ status: "paused" })).toMatchObject({
      public: true,
      status: "paused",
    })
    expect(await set({ status: "paused", public: false })).toMatchObject({
      public: false,
    })
    await expectError(
      await asOwner(
        ...mutate("workflows.setStatus", {
          id: w.id,
          status: "live",
          public: "yes",
        })
      ),
      422
    )
    expect(
      (await json<WorkflowSummary[]>(asOwner(query("workflows.list")))).find(
        (x) => x.id === w.id
      )!.public
    ).toBe(false)
  })
})

describe("a workflow that is not public", () => {
  it("does not exist for visitors, not even with sample papers", async () => {
    const w = await newWorkflow()
    const run = await runToEnd(w.id, [SAMPLE])
    await saveTest(w.id, "A test", [SAMPLE])
    const page = new URL(run.files[0].pages[0].url, "https://x.test").pathname
    for (const path of [
      query("workflows.get", { id: w.id }),
      query("runs.list", { workflowId: w.id }),
      query("tests.list", { workflowId: w.id }),
      query("workflows.analytics", { id: w.id }),
    ])
      await expectError(await call(path), 404)
    await expectError(await call(query("runs.get", { id: run.id })), 404)
    await expectError(await call(page), 404)
    await expectError(await visit(w.id, [SAMPLE]), 404)
    for (const path of [
      query("workflows.list"),
      query("runs.list", {}),
      query("runs.list", { review: true }),
    ]) {
      expect(await (await call(path)).text()).not.toContain(w.id)
      expect(
        await (
          await asOwner(
            path === query("runs.list", { review: true })
              ? query("runs.list", {})
              : path
          )
        ).text()
      ).toContain(w.id)
    }
    expect((await asOwner(page)).status).toBe(200)
  })
})

describe("a public workflow", () => {
  it("shows runs of sample papers and hides every trace of the others", async () => {
    setModelForTests(scripted({ read: badForm }))
    const id = await makePublic()
    const shown = await runToEnd(id, [SAMPLE])
    const hidden = await runToEnd(id, [PRIVATE])
    const mixed = await runToEnd(id, [SAMPLE, PRIVATE])
    await env.DB.prepare(
      "UPDATE runs SET reason = 'A private reason.', needs_review = 1 WHERE id IN (?, ?)"
    )
      .bind(hidden.id, mixed.id)
      .run()
    const path = (r: RunDetail, i = 0) =>
      new URL(r.files[i].pages[0].url, "https://x.test").pathname

    expect((await call(query("runs.get", { id: shown.id }))).status).toBe(200)
    expect((await call(path(shown))).status).toBe(200)
    for (const r of [hidden, mixed])
      await expectError(await call(query("runs.get", { id: r.id })), 404)
    await expectError(await call(path(hidden)), 404)
    await expectError(await call(path(mixed, 0)), 404)
    await expectError(await call(path(mixed, 1)), 404)

    expect(
      (await list(query("runs.list", { workflowId: id }))).map((r) => r.id)
    ).toEqual([shown.id])
    expect(
      await list(query("runs.list", { workflowId: id, review: true }))
    ).toEqual([])
    const all = (await list(query("runs.list", {}))).map((r) => r.id)
    expect(all).toContain(shown.id)
    for (const r of [hidden, mixed]) expect(all).not.toContain(r.id)

    const a = await json<Analytics>(call(query("workflows.analytics", { id })))
    expect(a).toMatchObject({
      live: { total: 1, problem: 1 },
      sources: { website: 1 },
      waitingForReview: 0,
    })
    expect(a.days.at(-1)!.total).toBe(1)
    expect(JSON.stringify(a)).not.toContain("private")
    const counts = async (as: typeof call) =>
      (await json<WorkflowSummary[]>(as(query("workflows.list")))).find(
        (w) => w.id === id
      )!.counts.total
    expect(await counts(call)).toBe(1)
    expect(await counts(asOwner)).toBe(3)
    expect(
      await json<Analytics>(asOwner(query("workflows.analytics", { id })))
    ).toMatchObject({
      live: { total: 3 },
      waitingForReview: 2,
      topReasons: [{ text: "A private reason.", count: 2 }, { count: 1 }],
    })
  })
  it("shows only the tests made of sample papers", async () => {
    const id = await makePublic()
    const open = await saveTest(id, "Open", [SAMPLE])
    const secret = await saveTest(id, "Secret", [PRIVATE])
    expect(
      (
        await json<TestCase[]>(call(query("tests.list", { workflowId: id })))
      ).map((t) => t.id)
    ).toEqual([open.id])
    expect(
      await json(asOwner(query("tests.list", { workflowId: id })))
    ).toHaveLength(2)
    expect(
      (await json<Analytics>(call(query("workflows.analytics", { id })))).tests
        .total
    ).toBe(1)
    await env.DB.batch(
      [open, secret].map((test) =>
        env.DB.prepare(
          `INSERT INTO runs (id, workflow_id, version, mode, source, status, verdict, expected, test_round, created_at)
           VALUES (?1, ?2, 1, 'test', 'website', 'done', 'pass', 'pass', 'now', 'now')`
        ).bind(`round-${test.id}`, id)
      )
    )
    await env.DB.prepare(
      "INSERT INTO run_files (run_id, file_id, position) VALUES (?, ?, 0), (?, ?, 0)"
    )
      .bind(
        `round-${open.id}`,
        open.files[0].id,
        `round-${secret.id}`,
        secret.files[0].id
      )
      .run()
    const rounds = async (as: typeof call) =>
      (await json<Analytics>(as(query("workflows.analytics", { id }))))
        .testRounds
    expect(await rounds(call)).toMatchObject([{ right: 1 }])
    expect(await rounds(asOwner)).toMatchObject([{ right: 2 }])
    expect(
      (await json<Analytics>(asOwner(query("workflows.analytics", { id }))))
        .tests.total
    ).toBe(2)
    await env.DB.prepare("UPDATE files SET pages = 1").run()
    for (const [test, status] of [
      [open, 200],
      [secret, 404],
    ] as const) {
      await env.FILES.put(`pages/${test.files[0].id}/1`, png(), {
        httpMetadata: { contentType: "image/png" },
      })
      expect((await call(`/api/files/${test.files[0].id}/1`)).status).toBe(
        status
      )
    }
  })
  it("tells nobody where results go, however the address is written", async () => {
    const target = "https://hooks.example.com/secret-path-123/"
    const id = await makePublic(
      formDef({
        name: "Send to HOOKS.example.com/secret-path-123",
        sentence:
          "Send it to hooks.example.com/Secret-Path-123 and Boss@Company.test.",
        fields: formDef().fields.map((f) => ({
          ...f,
          description: `${f.description} (ask boss@company.test)`,
        })),
        actions: [
          webhook({ target }),
          {
            id: "m",
            when: ["problem"],
            type: "email",
            target: "boss@company.test",
          },
        ],
      })
    )
    const run = await runToEnd(id, [SAMPLE], { mode: "test" })
    for (const path of [
      query("workflows.list"),
      query("workflows.get", { id }),
      query("runs.list", {}),
      query("runs.list", { workflowId: id }),
      query("runs.get", { id: run.id }),
    ]) {
      const body = await (await call(path)).text()
      expect(body).toContain(id)
      expect(body).not.toMatch(/secret-path-123|boss@company\.test/i)
    }
  })
})

describe("a visitor's run", () => {
  it("is always a test of sample papers and sends nothing", async () => {
    const [hooks, mail] = [catchWebhooks(), catchMail()]
    const id = await makePublic(formDef({ actions: [webhook()] }))
    const r = await visit(id, [{ ...SAMPLE, name: "rude words.png" }], {
      mode: "live",
    })
    expect(r.status).toBe(202)
    const { run } = await delivered((await json<RunSummary>(r)).id)
    expect(run).toMatchObject({
      mode: "test",
      status: "done",
      needsReview: false,
      deliveries: [{ status: "skipped_test" }],
      files: [{ name: "leave-signed.png" }],
    })
    expect((await call(query("runs.get", { id: run.id }))).status).toBe(200)
    expect([hooks, mail]).toEqual([[], []])
    expect((await json<Session>(asOwner(query("session.get")))).pagesLeft).toBe(
      Number(env.PAGES_PER_DAY) - 1
    )
  })
  it("is refused without papers, and when the workflow is not live", async () => {
    const id = await makePublic()
    await expectError(await visit(id, []), 400)
    for (const status of ["draft", "paused"] as const)
      await expectError(
        await visit(await makePublic(formDef(), status), [SAMPLE]),
        409
      )
    expect(await json(asOwner(query("runs.list", { workflowId: id })))).toEqual(
      []
    )
    expect((await json<Session>(asOwner(query("session.get")))).pagesLeft).toBe(
      Number(env.PAGES_PER_DAY)
    )
  })
  it("counts against the daily limit", async () => {
    await env.DB.prepare("INSERT INTO usage (day, pages) VALUES (?, ?)")
      .bind(today(), Number(env.PAGES_PER_DAY))
      .run()
    expect(
      (await expectError(await visit(await makePublic(), [SAMPLE]), 429)).code
    ).toBe("daily_limit")
  })
  it("may start five times a minute for each address; signing in is counted apart", async () => {
    const id = await makePublic()
    const ip = newIp()
    for (let i = 0; i < 5; i++) {
      const r = await visit(id, [SAMPLE], {}, ip)
      expect(r.status).toBe(202)
      // Or its reading is counted in the next test
      await finished((await json<RunSummary>(r)).id)
    }
    expect(
      (await expectError(await visit(id, [SAMPLE], {}, ip), 429)).code
    ).toBe("too_many_tries")
    expect((await visit(id, [SAMPLE])).status).toBe(202)
    expect(
      (
        await call(
          ...mutate("session.signIn", { key: "test-owner-key" }, { ip })
        )
      ).status
    ).toBe(200)
  })
  it("reuses a finished reading of the same papers, rule and day only", async () => {
    const model = scripted({ read: goodForm })
    setModelForTests(model)
    const id = await makePublic()
    const start = async (files: Upload[], extra?: Record<string, string>) => {
      const run = await finished(
        (await json<RunSummary>(visit(id, files, extra))).id
      )
      return run.id
    }
    const first = await start([SAMPLE])
    expect(await start([SAMPLE])).toBe(first)
    expect(model.calls).toHaveLength(1)
    expect((await json<Session>(asOwner(query("session.get")))).pagesLeft).toBe(
      Number(env.PAGES_PER_DAY) - 1
    )
    expect(await start([OTHER_SAMPLE])).not.toBe(first)
    expect(await start([SAMPLE, OTHER_SAMPLE])).not.toBe(first)
    expect(
      (await getRun(await start([SAMPLE], { expected: "problem" }))).expected
    ).toBe("problem")
    await env.DB.prepare(
      "UPDATE runs SET created_at = '2020-01-01T00:00:00.000Z' WHERE id = ?"
    )
      .bind(first)
      .run()
    const second = await start([SAMPLE])
    expect(second).not.toBe(first)
    await asOwner(...mutate("workflows.update", { id, definition: formDef() }))
    await asOwner(...mutate("workflows.setStatus", { id, status: "live" }))
    expect((await getRun(await start([SAMPLE]))).version).toBe(2)
  })
  it("never reuses a live run", async () => {
    const id = await makePublic()
    const live = await runToEnd(id, [SAMPLE])
    const mine = await json<RunSummary>(visit(id, [SAMPLE]))
    expect(mine).toMatchObject({ mode: "test" })
    expect(mine.id).not.toBe(live.id)
  })
})

describe("an Idempotency-Key from the website", () => {
  const asOwnerWith = async (id: string, key: string) =>
    json<RunSummary>(
      asOwner(`/api/workflows/${id}/runs`, {
        method: "POST",
        body: uploadForm([SAMPLE], { mode: "live" }),
        headers: { "Idempotency-Key": key },
      })
    )
  it("gives the first run again, also to two clicks at the same moment, and acts once", async () => {
    const hooks = catchWebhooks()
    const id = await makePublic(formDef({ actions: [webhook()] }))
    const [a, b] = await Promise.all([
      asOwnerWith(id, "click-1"),
      asOwnerWith(id, "click-1"),
    ])
    expect(a.id).toBe(b.id)
    await delivered(a.id)
    expect((await asOwnerWith(id, "click-1")).id).toBe(a.id)
    expect((await asOwnerWith(id, "click-2")).id).not.toBe(a.id)
    expect(
      await json(asOwner(query("runs.list", { workflowId: id })))
    ).toHaveLength(2)
    expect((await json<Session>(asOwner(query("session.get")))).pagesLeft).toBe(
      Number(env.PAGES_PER_DAY) - 2
    )
    expect(new Set(hooks.map((h) => h.headers.get("webhook-id"))).size).toBe(
      hooks.length
    )
  })
  it("without one, every upload is a run of its own", async () => {
    const id = await makePublic()
    const [a, b] = await Promise.all(
      [1, 2].map(async () => json<RunSummary>(upload(id, [SAMPLE])))
    )
    expect(a.id).not.toBe(b.id)
  })
  it("never mixes a visitor with the owner or with another workflow", async () => {
    const id = await makePublic()
    const visitor = async () =>
      json<RunSummary>(
        visit(id, [OTHER_SAMPLE], {}, newIp(), { "Idempotency-Key": "same" })
      )
    const [v1, v2] = await Promise.all([visitor(), visitor()])
    expect(v1.id).toBe(v2.id)
    const owner = await asOwnerWith(id, "same")
    expect(owner).toMatchObject({ mode: "live" })
    expect(owner.id).not.toBe(v1.id)
    expect((await visitor()).id).toBe(v1.id)
    expect((await asOwnerWith(await makePublic(), "same")).id).not.toBe(
      owner.id
    )
  })
  it("may have at most 200 characters", async () => {
    const w = await newWorkflow()
    await expectError(
      await asOwner(`/api/workflows/${w.id}/runs`, {
        method: "POST",
        body: uploadForm([SAMPLE], { mode: "live" }),
        headers: { "Idempotency-Key": "x".repeat(201) },
      }),
      400
    )
  })
})

describe("the key of a workflow", () => {
  it("opens the runs of that workflow only, without addresses, so a slow answer can be fetched later", async () => {
    const w = await newWorkflow(
      formDef({ actions: [webhook({ when: ["problem"] })] })
    )
    const run = await runToEnd(w.id, [PRIVATE])
    const get = async (key: string) =>
      call(`/api/runs/${run.id}`, {
        headers: { Authorization: `Bearer ${key}` },
      })
    await expectError(await get("anything"), 404)
    const r = await get(await newKey(w.id))
    expect(r.status).toBe(200)
    const body = await r.text()
    expect(JSON.parse(body)).toMatchObject({ id: run.id, verdict: "pass" })
    expect(body).not.toContain("secret-path-123")
    await expectError(await get(await newKey((await newWorkflow()).id)), 404)
  })
})

it("the sample papers used here are the ones the server knows", () => {
  expect(Object.keys(samples.files)).toEqual(
    expect.arrayContaining([SAMPLE.name, OTHER_SAMPLE.name])
  )
})
