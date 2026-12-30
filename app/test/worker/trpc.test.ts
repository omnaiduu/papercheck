/** The calls of the website as a whole: who may use each one, and what the way in lets through. */
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { RunDetail, TestCase, Workflow } from "../../shared/types"
import { setModelForTests } from "../../worker/model"
import { appRouter } from "../../worker/trpc/router"
import {
  asOwner,
  badForm,
  call,
  env,
  expectError,
  formDef,
  finished,
  fresh,
  login,
  mutate,
  newKey,
  newWorkflow,
  query,
  runToEnd,
  scripted,
  uploadForm,
} from "./helpers"

type Name = Parameters<typeof query>[0]
const procedures = appRouter._def.procedures as unknown as Record<
  Name,
  { _def: { type: "query" | "mutation" } }
>
const names = Object.keys(procedures) as Name[]
const send = (name: Name, input: unknown, init: { cookie?: string } = {}) =>
  procedures[name]._def.type === "query"
    ? call(query(name, input), init)
    : call(...mutate(name, input, init))

beforeEach(async () => {
  await fresh()
  setModelForTests(scripted({ read: badForm }))
})

/** A visitor with a cookie of their own. */
async function visitor(ip: string) {
  const r = await call(
    ...mutate("workflows.create", { definition: formDef() }, { ip })
  )
  const cookie = r.headers.get("Set-Cookie")!.split(";")[0]
  return { cookie, workflow: (await r.json()) as Workflow }
}

describe("the things of one person", () => {
  /** What is asked for, and the answer to somebody else. A new call must be added here, or this does not compile. */
  type Asked = { input: unknown; answer: number | "nothing" | "their own" }
  const about = (
    workflowId: string,
    runId: string,
    testId: string,
    deliveryId: string,
    hidden: 403 | 404
  ): Record<Name, Asked> => ({
    "session.get": { input: undefined, answer: "their own" },
    "session.signIn": { input: { key: "wrong" }, answer: 401 },
    "session.signOut": { input: undefined, answer: "their own" },
    "workflows.list": { input: undefined, answer: "nothing" },
    "workflows.get": {
      input: { id: workflowId },
      answer: hidden === 404 ? 404 : "nothing",
    },
    "workflows.create": { input: { definition: {} }, answer: 422 },
    "workflows.update": {
      input: { id: workflowId, definition: formDef() },
      answer: hidden,
    },
    "workflows.delete": { input: { id: workflowId }, answer: hidden },
    "workflows.setStatus": {
      input: { id: workflowId, status: "live" },
      answer: hidden,
    },
    "workflows.createKey": {
      input: { id: workflowId },
      answer: hidden === 404 ? 404 : "their own",
    },
    "workflows.giveAddress": {
      input: { id: workflowId },
      answer: hidden === 404 ? 404 : "nothing",
    },
    "workflows.analytics": {
      input: { id: workflowId },
      answer: hidden === 404 ? 404 : "nothing",
    },
    chat: {
      input: { workflowId, messages: [{ role: "user", content: "hi" }] },
      answer: hidden,
    },
    "runs.list": {
      input: { workflowId },
      answer: hidden === 404 ? 404 : "nothing",
    },
    "runs.get": { input: { id: runId }, answer: 404 },
    "runs.explain": { input: { id: runId }, answer: 404 },
    "runs.review": { input: { id: runId, verdict: "pass" }, answer: 404 },
    "tests.list": {
      input: { workflowId },
      answer: hidden === 404 ? 404 : "nothing",
    },
    "tests.delete": { input: { id: testId }, answer: 404 },
    "tests.run": { input: { id: testId }, answer: 404 },
    "tests.runAll": { input: { workflowId }, answer: hidden },
    "tests.setExpected": {
      input: { id: testId, expected: "problem" },
      answer: 404,
    },
    "tests.examples": { input: { workflowId }, answer: 404 },
    "tests.look": { input: { workflowId }, answer: 404 },
    "tests.setKind": {
      input: { workflowId, field: "form.also_fee", kind: "tax" },
      answer: 404,
    },
    "tests.trySamples": { input: undefined, answer: "their own" },
    "deliveries.retry": { input: { id: deliveryId }, answer: 404 },
    "settings.get": { input: undefined, answer: 401 },
    "settings.save": { input: { approvedSenders: [] }, answer: 401 },
    "emails.log": { input: undefined, answer: "nothing" },
  })

  const addDelivery = (id: string, runId: string) =>
    env.DB.prepare(
      `INSERT INTO deliveries (id, run_id, action_id, type, target, status, attempts, updated_at)
       VALUES (?, ?, 'a', 'webhook', 'https://hooks.example.com/private-target', 'failed', 5, '2026-01-01')`
    )
      .bind(id, runId)
      .run()

  async function check(asked: Record<Name, Asked>, secrets: string[]) {
    const { cookie } = await visitor("198.51.100.77")
    for (const who of [undefined, cookie])
      for (const name of names) {
        const { input, answer } = asked[name]
        const r = await send(name, input, { cookie: who })
        const text = await r.clone().text()
        for (const secret of secrets)
          expect(text, `${name} tells a secret`).not.toContain(secret)
        if (typeof answer === "number") await expectError(r, answer)
        else expect(r.status, `${name}: ${text}`).toBe(200)
      }
  }
  it("are closed to other visitors in every call", async () => {
    const { cookie, workflow } = await visitor("198.51.100.76")
    const form = (extra: Record<string, string>) => ({
      method: "POST",
      body: uploadForm(
        [{ name: "private-paper.png", document: "form" }],
        extra
      ),
      cookie,
    })
    await call(
      ...mutate(
        "workflows.setStatus",
        { id: workflow.id, status: "live" },
        { cookie }
      )
    )
    const started = await call(
      `/api/workflows/${workflow.id}/runs`,
      form({ mode: "live" })
    )
    const run = await finished(((await started.json()) as RunDetail).id)
    const saved = await call(
      `/api/workflows/${workflow.id}/tests`,
      form({ name: "private-test", expected: "pass" })
    )
    const test = (await saved.json()) as TestCase
    await addDelivery("d-guest", run.id)
    await check(about(workflow.id, run.id, test.id, "d-guest", 403), [
      run.id,
      test.id,
      "private-paper",
      "private-test",
      "private-target",
      run.reason!,
    ])
    // The same addresses do open for the person who made them
    for (const [name, input] of [
      ["runs.get", { id: run.id }],
      ["tests.list", { workflowId: workflow.id }],
      ["runs.review", { id: run.id, verdict: "pass" }],
      ["tests.delete", { id: test.id }],
    ] as const)
      expect((await send(name, input, { cookie })).status, name).toBe(200)
  })
  it("are closed to every visitor when they are the owner's", async () => {
    const w = await newWorkflow(formDef({ name: "Private rule" }))
    const run = await runToEnd(w.id, [
      { name: "private-paper.png", document: "form" },
    ])
    const saved = await asOwner(`/api/workflows/${w.id}/tests`, {
      method: "POST",
      body: uploadForm([{ document: "form" }], {
        name: "private-test",
        expected: "pass",
      }),
    })
    const test = (await saved.json()) as TestCase
    await addDelivery("d-owner", run.id)
    await check(about(w.id, run.id, test.id, "d-owner", 404), [
      w.id,
      run.id,
      test.id,
      "Private rule",
      "private-paper",
      "private-test",
      "private-target",
    ])
    expect(
      await (await asOwner(query("runs.get", { id: run.id }))).text()
    ).toMatch(/private-paper/)
  })
})

describe("the plain address of a run", () => {
  it("opens with the key of the workflow only", async () => {
    const w = await newWorkflow(formDef(), "live", true)
    const run = await runToEnd(w.id, [{ document: "form" }])
    const at = `/api/runs/${run.id}`
    const withKey = (key: string) =>
      call(at, { headers: { Authorization: `Bearer ${key}` } })
    expect((await withKey(await newKey(w.id))).status).toBe(200)
    await expectError(await withKey("pc_wrong"), 404)
    await expectError(await call(at), 404)
    await expectError(await asOwner(at), 404)
  })
})

describe("another website", () => {
  it("is refused by every call that changes something, before anything happens", async () => {
    const cookie = await login()
    const evil: Record<string, string>[] = [
      { Origin: "https://evil.test" },
      { Origin: "null" },
      { "Sec-Fetch-Site": "cross-site" },
    ]
    for (const name of names.filter(
      (n) => procedures[n]._def.type === "mutation"
    ))
      for (const headers of evil) {
        const r = await call(...mutate(name, {}, { cookie, headers }))
        expect((await expectError(r, 403)).code).toBe("other_site")
        expect(r.headers.get("Set-Cookie")).toBeNull()
      }
  })
  it("cannot change something with a link, a form or a changed method", async () => {
    const cookie = await login()
    const w = await newWorkflow()
    const input = { id: w.id }
    await expectError(
      await call(query("workflows.delete", input), { cookie }),
      405
    )
    const at = "/api/trpc/workflows.delete"
    const body = JSON.stringify(input)
    for (const type of ["text/plain", "application/x-www-form-urlencoded"])
      await expectError(
        await call(at, {
          method: "POST",
          cookie,
          body,
          headers: { "Content-Type": type },
        }),
        415
      )
    expect((await asOwner(query("workflows.get", input))).status).toBe(200)
  })
})

describe("the way in", () => {
  it("gives a guest one safe cookie with the first change", async () => {
    const r = await call(
      ...mutate("workflows.create", { definition: formDef() })
    )
    expect(r.headers.getSetCookie()).toHaveLength(1)
    expect(r.headers.get("Set-Cookie")).toMatch(
      /^papercheck_guest=[\w-]{43};(?=.*HttpOnly)(?=.*Secure)(?=.*SameSite=Lax)/
    )
  })
  it("keeps that cookie when the change is refused after it was given", async () => {
    const r = await call(...mutate("workflows.create", { definition: {} }))
    await expectError(r, 422)
    expect(r.headers.getSetCookie()).toHaveLength(1)
  })
  it("takes one call in a request, so that one person never becomes two guests", async () => {
    const count = async () =>
      env.DB.prepare("SELECT count(*) AS n FROM workflows").first("n")
    const before = await count()
    const input = { definition: formDef() }
    for (const search of ["?batch=1", ""]) {
      const r = await call(
        `/api/trpc/workflows.create,workflows.create${search}`,
        { json: { 0: input, 1: input } }
      )
      expect([400, 404]).toContain(r.status)
      expect(r.headers.get("Set-Cookie")).toBeNull()
    }
    expect(await count()).toBe(before)
  })
  it("refuses what is too large, also without a length", async () => {
    const stream = (size: number) =>
      new Blob(['{"key":"', "x".repeat(size), '"}']).stream()
    const at = (name: Name) => `/api/trpc/${name}`
    const headers = { "Content-Type": "application/json" }
    for (const [name, size] of [
      ["session.signIn", 5_000],
      ["workflows.create", 1_000_001],
      ["workflows.setStatus", 1_000_001],
      ["chat", 1_000_001],
    ] as const) {
      const long = "x".repeat(size)
      await expectError(await call(...mutate(name, { key: long })), 413)
      const r = await call(at(name), {
        method: "POST",
        headers,
        body: stream(size),
      })
      await expectError(r, 413)
    }
    // The small limit holds however the address is written
    const r = await call("/api/trpc/session%2EsignIn", {
      json: { key: "x".repeat(5_000) },
    })
    expect([404, 413]).toContain(r.status)
  })
  it("counts sign-in tries however the address is written", async () => {
    const ip = "203.0.113.99"
    const paths = ["session.signIn", "session%2EsignIn", "session.signIn/"]
    const got: number[] = []
    for (let i = 0; i < 9; i++)
      got.push(
        (
          await call(`/api/trpc/${paths[i % 3]}`, {
            json: { key: `wrong-${i}` },
            ip,
          })
        ).status
      )
    expect(got.filter((s) => s === 401).length).toBeLessThanOrEqual(5)
    expect(got.every((s) => [401, 404, 429].includes(s))).toBe(true)
    await expectError(
      await call(
        ...mutate("session.signIn", { key: "test-owner-key" }, { ip })
      ),
      429
    )
  })
  it("keeps status, code and words of a refusal, and says no more", async () => {
    const refused = async (r: Response) => ({
      status: r.status,
      ...((await r.json()) as object),
    })
    expect(await refused(await call(query("runs.get", { id: "x" })))).toEqual({
      status: 404,
      error: {
        code: -32603,
        message: "This run does not exist.",
        data: { httpStatus: 404, code: "not_found" },
      },
    })
    expect(
      await expectError(
        await asOwner(
          ...mutate("workflows.setStatus", { id: "x", status: "flying" })
        ),
        422
      )
    ).toEqual({
      code: "invalid",
      message:
        '"status": Invalid option: expected one of "draft"|"live"|"paused".',
    })
    expect(
      await expectError(
        await call("/api/trpc/workflows.get?input=%7B%22id"),
        400
      )
    ).toEqual({
      code: "bad_request",
      message: "This request is not valid JSON.",
    })
  })
  it("does not tell what went wrong inside, but logs it", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {})
    setModelForTests({
      complete: () => Promise.reject(new TypeError("inner secret")),
    })
    const r = await asOwner(
      ...mutate("chat", { messages: [{ role: "user", content: "A rule" }] })
    )
    const text = await r.clone().text()
    expect((await expectError(r, 500, 502)).message).toMatch(/again/i)
    expect(text).not.toMatch(/inner secret|stack|worker\//)
    if (r.status === 500) expect(log).toHaveBeenCalled()
    log.mockRestore()
  })
  it("answers with the headers of the other addresses", async () => {
    for (const path of [query("workflows.list"), "/api/trpc/nothing"]) {
      const { headers } = await call(path)
      expect(headers.get("Cache-Control")).toBe("no-store")
      expect(headers.get("X-Content-Type-Options")).toBe("nosniff")
    }
  })
})
