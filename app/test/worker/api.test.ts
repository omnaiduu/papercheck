import { beforeEach, describe, expect, it } from "vitest"
import { explain } from "../../shared/explain"
import type {
  ChatReply,
  RunSummary,
  Session,
  Workflow,
  WorkflowSummary,
} from "../../shared/types"
import { setModelForTests } from "../../worker/model"
import {
  asOwner,
  call,
  env,
  expectError,
  finished,
  formDef,
  fresh,
  goodForm,
  JPG,
  login,
  newKey,
  newWorkflow,
  png,
  runToEnd,
  scripted,
  text,
  today,
  upload,
  uploadForm,
  webhook,
  WEBP,
  type Upload,
  query,
  mutate,
} from "./helpers"

beforeEach(fresh)
const json = async <T>(r: Response | Promise<Response>) =>
  (await (await r).json()) as T

describe("session", () => {
  it("knows visitors", async () => {
    expect(await json<Session>(call(query("session.get")))).toEqual({
      owner: false,
      pagesLeft: null,
    })
  })
  it("lets the owner in with a safe cookie, and out again", async () => {
    const r = await call(...mutate("session.signIn", { key: "test-owner-key" }))
    expect(r.status).toBe(200)
    expect(await json<Session>(r.clone())).toMatchObject({ owner: true })
    const set = r.headers.get("Set-Cookie")!
    expect(set).toMatch(/HttpOnly/i)
    expect(set).toMatch(/Secure/i)
    expect(set).toMatch(/SameSite=(Lax|Strict)/i)
    expect(set).not.toContain("test-owner-key")
    const cookie = set.split(";")[0]
    expect(
      await json<Session>(call(query("session.get"), { cookie }))
    ).toMatchObject({ owner: true })
    const out = await call(...mutate("session.signOut", undefined, { cookie }))
    expect(out.ok).toBe(true)
    expect(out.headers.get("Set-Cookie")).toMatch(
      /Max-Age=0|Expires=Thu, 01 Jan 1970/i
    )
  })
  it("does not trust a changed cookie", async () => {
    const [name, ...value] = (await login()).split("=")
    const v = value.join("=")
    for (const forged of [
      `${name}=owner`,
      `${name}=`,
      `${name}=${v[0] === "a" ? "b" : "a"}${v.slice(1)}`,
    ])
      expect(
        await json<Session>(call(query("session.get"), { cookie: forged }))
      ).toMatchObject({ owner: false })
  })
  it("refuses a wrong key, and every try after the fifth in a minute", async () => {
    const ip = "203.0.113.7"
    for (let i = 0; i < 5; i++) {
      const r = await call(
        ...mutate("session.signIn", { key: `wrong-${i}` }, { ip })
      )
      await expectError(r, 401)
      expect(r.headers.get("Set-Cookie")).toBeNull()
    }
    await expectError(
      await call(
        ...mutate("session.signIn", { key: "test-owner-key" }, { ip })
      ),
      429
    )
    expect(
      (
        await call(
          ...mutate(
            "session.signIn",
            { key: "test-owner-key" },
            { ip: "203.0.113.8" }
          )
        )
      ).status
    ).toBe(200)
  })
})

describe("visitors", () => {
  const id = "no-such-id"
  it.each([
    mutate("workflows.update", { id, definition: formDef() }),
    mutate("workflows.delete", { id }),
    mutate("workflows.setStatus", { id, status: "live" }),
    mutate("workflows.createKey", { id }),
    [
      `/api/workflows/${id}/tests`,
      { method: "POST", body: uploadForm([{}], { mode: "live" }) },
    ] as const,
    mutate("tests.runAll", { workflowId: id }),
    mutate("tests.delete", { id }),
    mutate("tests.run", { id }),
    mutate("runs.explain", { id }),
    mutate("runs.review", { id, verdict: "pass", note: "" }),
    mutate("deliveries.retry", { id }),
  ])("find nothing with %s", async (path, init) => {
    await expectError(await call(path, init), 404)
  })
  it.each([
    [404, false],
    [403, true],
  ])("change nothing (%i when public is %s)", async (status, shown) => {
    const w = await newWorkflow(formDef(), "live", shown)
    await expectError(
      await call(...mutate("workflows.delete", { id: w.id })),
      status
    )
    await expectError(
      await call(
        ...mutate("workflows.setStatus", { id: w.id, status: "paused" })
      ),
      status
    )
    expect(
      await json<Workflow>(asOwner(query("workflows.get", { id: w.id })))
    ).toMatchObject({ status: "live" })
  })
  it("see workflows without addresses", async () => {
    const actions = [
      webhook(),
      {
        id: "mail",
        when: ["problem" as const],
        type: "email" as const,
        target: "boss@company.test",
        subject: "{{verdict}}",
        body: "{{reason}}",
      },
    ]
    const w = await newWorkflow(formDef({ actions }), "live", true)
    expect(w.emailAddress).toMatch(/^check\+[^@\s]+@example\.test$/)
    expect(w.definition.actions.map((a) => a.target)).toEqual(
      actions.map((a) => a.target)
    )
    const r = await call(query("workflows.get", { id: w.id }))
    expect(r.status).toBe(200)
    const body = await r.text()
    expect(JSON.parse(body)).toMatchObject({
      id: w.id,
      emailAddress: null,
      definition: {
        name: "Form check",
        actions: [
          { id: "hook", type: "webhook" },
          { id: "mail", type: "email" },
        ],
      },
    })
    for (const secret of [
      "secret-path-123",
      "boss@company.test",
      w.emailAddress!,
    ]) {
      expect(body).not.toContain(secret)
      expect(await (await call(query("workflows.list"))).text()).not.toContain(
        secret
      )
    }
  })
  it("see runs without addresses", async () => {
    setModelForTests(scripted({ read: goodForm }))
    const w = await newWorkflow(formDef({ actions: [webhook()] }))
    const run = await runToEnd(w.id, [{ document: "form" }], {
      mode: "test",
      expected: "pass",
    })
    expect(JSON.stringify(run)).toContain("secret-path-123")
    const r = await call(`/api/runs/${run.id}`, {
      headers: { Authorization: `Bearer ${await newKey(w.id)}` },
    })
    expect(r.status).toBe(200)
    expect(await r.text()).not.toContain("secret-path-123")
  })
})

describe("workflows", () => {
  it("are created as a draft with an explanation made by code", async () => {
    const w = await newWorkflow(formDef(), "draft")
    expect(w).toMatchObject({
      status: "draft",
      version: 1,
      definition: formDef(),
      explanation: explain(formDef()),
    })
    const list = await json<WorkflowSummary[]>(asOwner(query("workflows.list")))
    expect(list).toContainEqual(
      expect.objectContaining({
        id: w.id,
        name: "Form check",
        status: "draft",
        version: 1,
        counts: { total: 0, pass: 0, problem: 0, not_sure: 0, failed: 0 },
      })
    )
  })
  it("get a new version and go back to draft when changed; old runs keep their rule", async () => {
    setModelForTests(scripted({ read: goodForm }))
    const w = await newWorkflow()
    const run = await runToEnd(w.id, [{ document: "form" }])
    const next = formDef({ name: "Second name" })
    const r = await asOwner(
      ...mutate("workflows.update", { id: w.id, definition: next })
    )
    expect(r.status).toBe(200)
    expect(await json<Workflow>(r)).toMatchObject({
      id: w.id,
      status: "draft",
      version: 2,
      definition: { name: "Second name" },
    })
    expect(
      await json(asOwner(query("runs.get", { id: run.id })))
    ).toMatchObject({
      version: 1,
      definition: { name: "Form check" },
    })
  })
  it("can be published, paused and deleted", async () => {
    const w = await newWorkflow()
    expect(w.status).toBe("live")
    expect(
      await json(
        asOwner(
          ...mutate("workflows.setStatus", { id: w.id, status: "paused" })
        )
      )
    ).toMatchObject({ status: "paused" })
    expect(
      (await asOwner(...mutate("workflows.delete", { id: w.id }))).status
    ).toBe(200)
    await expectError(await call(query("workflows.get", { id: w.id })), 404)
    await expectError(
      await asOwner(...mutate("workflows.delete", { id: w.id })),
      404
    )
  })
  it.each([
    [
      "an unknown operation",
      { definition: { ...formDef(), formula: { looks_forged: true } } },
    ],
    ["a field that is not there", { definition: formDef({ fields: [] }) }],
    ["no definition", {}],
  ])("are refused with %s", async (_, body) => {
    const before = (await json<unknown[]>(asOwner(query("workflows.list"))))
      .length
    await expectError(
      await asOwner(...mutate("workflows.create", body)),
      400,
      422
    )
    expect(
      await json<unknown[]>(asOwner(query("workflows.list")))
    ).toHaveLength(before)
  })
  it("answers bad requests with a plain error", async () => {
    await expectError(
      await asOwner("/api/trpc/workflows.create", {
        method: "POST",
        body: "{",
        headers: { "Content-Type": "application/json" },
      }),
      400
    )
    const w = await newWorkflow()
    await expectError(
      await asOwner(
        ...mutate("workflows.update", { id: w.id, definition: { name: "x" } })
      ),
      400,
      422
    )
    await expectError(
      await asOwner(
        ...mutate("workflows.setStatus", { id: w.id, status: "flying" })
      ),
      400,
      422
    )
    expect(
      await json(asOwner(query("workflows.get", { id: w.id })))
    ).toMatchObject({
      version: 1,
      status: "live",
    })
    await expectError(
      await call(query("workflows.get", { id: "nothing-here" })),
      404
    )
    await expectError(
      await call(query("runs.get", { id: "nothing-here" })),
      404
    )
    await expectError(await call("/api/nothing-here"), 404)
    await expectError(await call("/api/trpc/nothing.here"), 404)
  })
  it("store only a hash of the key", async () => {
    const w = await newWorkflow()
    const key = await newKey(w.id)
    expect(key.length).toBeGreaterThanOrEqual(20)
    const row = await env.DB.prepare("SELECT * FROM workflows WHERE id = ?")
      .bind(w.id)
      .first()
    expect(row!.api_key_hash).toBeTruthy()
    expect(JSON.stringify(row)).not.toContain(key)
    expect(
      await (await asOwner(query("workflows.get", { id: w.id }))).text()
    ).not.toContain(key)
  })
  it("chat through the API", async () => {
    setModelForTests(
      scripted({
        chat: () => ({ kind: "draft", message: "Done.", draft: formDef() }),
      })
    )
    expect(
      await json<ChatReply>(
        asOwner(
          ...mutate("chat", {
            messages: [{ role: "user", content: "Check my form" }],
          })
        )
      )
    ).toMatchObject({ draft: { name: "Form check" } })
  })
})

describe("uploads", () => {
  const big = (n: number) => {
    const b = new Uint8Array(n)
    b.set(png())
    return b
  }
  it.each<[string, number, Upload[], Record<string, string>?]>([
    [
      "text that calls itself a PNG",
      415,
      [{ bytes: text("hello, I am not a picture") }],
    ],
    [
      "a program that calls itself a PDF",
      415,
      [{ bytes: text("MZ program"), name: "a.pdf", mime: "application/pdf" }],
    ],
    [
      "a GIF",
      415,
      [{ bytes: text("GIF89a......"), name: "a.gif", mime: "image/gif" }],
    ],
    ["one bad file among good ones", 415, [{}, { bytes: text("nope") }]],
    ["an empty file", 415, [{ bytes: new Uint8Array(0) }]],
    ["no file", 400, []],
    ["11 files", 413, Array.from({ length: 11 }, () => ({}))],
    ["more than 10 MB", 413, [{ bytes: big(10 * 1024 * 1024 + 1) }]],
    [
      "a kind of paper the workflow does not have",
      422,
      [{ document: "passport" }],
    ],
    ["an unknown mode", 422, [{}], { mode: "pretend" }],
  ])("refuses %s and starts no run", async (_, status, files, extra) => {
    const w = await newWorkflow()
    await expectError(await upload(w.id, files, extra), status)
    expect(
      await json<unknown[]>(asOwner(query("runs.list", { workflowId: w.id })))
    ).toEqual([])
    expect(await json<Session>(asOwner(query("session.get")))).toMatchObject({
      pagesLeft: Number(env.PAGES_PER_DAY),
    })
  })
  it("goes by the content, not by the name", async () => {
    setModelForTests(scripted({ read: goodForm }))
    const w = await newWorkflow()
    const files = [
      { name: "notes.txt", mime: "text/plain", document: "form" },
      { bytes: JPG, name: "b.png", document: "form" },
      { bytes: WEBP, name: "c.pdf", mime: "application/pdf", document: "form" },
    ]
    const run = await runToEnd(w.id, files)
    expect(run.files.map((f) => f.mime)).toEqual([
      "image/png",
      "image/jpeg",
      "image/webp",
    ])
    expect(run.files.map((f) => f.name)).toEqual(files.map((f) => f.name))
  })
  it("never passes a PDF of more than 20 pages", async () => {
    setModelForTests(scripted({ read: goodForm }))
    const n = 21
    const objects = [
      "<< /Type /Catalog /Pages 2 0 R >>",
      `<< /Type /Pages /Count ${n} /Kids [${Array.from({ length: n }, (_, i) => `${i + 3} 0 R`).join(" ")}] >>`,
      ...Array.from(
        { length: n },
        () => "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] >>"
      ),
    ]
    let pdf = "%PDF-1.4\n"
    const at = objects.map((o, i) => {
      const here = pdf.length
      pdf += `${i + 1} 0 obj\n${o}\nendobj\n`
      return here
    })
    const start = pdf.length
    pdf += `xref\n0 ${at.length + 1}\n0000000000 65535 f \n${at.map((x) => `${String(x).padStart(10, "0")} 00000 n \n`).join("")}`
    pdf += `trailer\n<< /Size ${at.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`
    const w = await newWorkflow()
    const r = await upload(w.id, [
      {
        bytes: text(pdf),
        name: "long.pdf",
        mime: "application/pdf",
        document: "form",
      },
    ])
    expect(r.status).toBe(202)
    expect(await finished((await json<RunSummary>(r)).id)).toMatchObject({
      status: "failed",
      verdict: null,
      error: expect.stringContaining("21 pages"),
    })
  })
  it("lists runs by mode and verdict", async () => {
    setModelForTests(scripted({ read: goodForm }))
    const w = await newWorkflow()
    const live = await runToEnd(w.id, [{ document: "form" }])
    const test = await runToEnd(w.id, [{ document: "form" }], {
      mode: "test",
      expected: "pass",
    })
    const ids = async (filter: object = {}) =>
      (
        await json<RunSummary[]>(
          asOwner(query("runs.list", { workflowId: w.id, ...filter }))
        )
      ).map((r) => r.id)
    expect((await ids()).sort()).toEqual([live.id, test.id].sort())
    expect(await ids({ mode: "live" })).toEqual([live.id])
    expect(await ids({ mode: "test" })).toEqual([test.id])
    expect((await ids({ verdict: "pass" })).length).toBe(2)
    expect(await ids({ verdict: "problem" })).toEqual([])
  })
})

describe("the daily page limit", () => {
  const use = (pages: number) =>
    env.DB.prepare("INSERT INTO usage (day, pages) VALUES (?, ?)")
      .bind(today(), pages)
      .run()
  const limit = Number(env.PAGES_PER_DAY)
  it("counts every page that was read", async () => {
    setModelForTests(scripted({ read: goodForm }))
    const w = await newWorkflow()
    await runToEnd(w.id, [{ document: "form" }, { document: "form" }])
    expect(await json<Session>(asOwner(query("session.get")))).toMatchObject({
      pagesLeft: limit - 2,
    })
  })
  it.each([
    ["none left", limit, 1],
    ["fewer left than sent", limit - 1, 2],
  ])("refuses a run with %s", async (_, used, sent) => {
    await use(used)
    const w = await newWorkflow()
    const error = await expectError(
      await upload(
        w.id,
        Array.from({ length: sent }, () => ({ document: "form" }))
      ),
      429
    )
    expect(error.code).toBe("daily_limit")
    expect(
      await json<unknown[]>(asOwner(query("runs.list", { workflowId: w.id })))
    ).toEqual([])
    expect(await json<Session>(asOwner(query("session.get")))).toMatchObject({
      pagesLeft: limit - used,
    })
  })
})
