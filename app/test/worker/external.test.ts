import { beforeEach, describe, expect, it } from "vitest"
import type { Finding, RunSummary } from "../../shared/types"
import { setModelForTests } from "../../worker/model"
import {
  asOwner,
  badForm,
  base64,
  call,
  expectError,
  formDef,
  fresh,
  getRun,
  login,
  newKey,
  newWorkflow,
  png,
  scripted,
  text,
  uploadForm,
  query,
} from "./helpers"

beforeEach(async () => {
  await fresh()
  setModelForTests(scripted({ read: badForm }))
})
const paper = (over: object = {}) => ({
  name: "form.png",
  mime: "image/png",
  base64: base64(png()),
  document: "form",
  ...over,
})
const post = (
  id: string,
  key: string | null,
  body: unknown = { files: [paper()] },
  headers: Record<string, string> = {}
) =>
  call(`/workflows/${id}/run`, {
    method: "POST",
    headers: { ...headers, ...(key && { Authorization: `Bearer ${key}` }) },
    ...(body instanceof FormData ? { body } : { json: body }),
  })
const runs = async (id: string) =>
  (await (
    await asOwner(query("runs.list", { workflowId: id }))
  ).json()) as RunSummary[]

describe("POST /workflows/:id/run", () => {
  it.each([
    ["JSON", () => ({ files: [paper()] })],
    ["multipart", () => uploadForm([{ document: "form" }])],
  ])("takes %s and answers with the result", async (_, body) => {
    const w = await newWorkflow()
    const r = await post(w.id, await newKey(w.id), body())
    expect(r.status).toBe(200)
    const out = (await r.json()) as {
      runId: string
      reason: string
      findings: Finding[]
    }
    expect(out).toMatchObject({
      runId: expect.any(String),
      status: "done",
      verdict: "problem",
      readings: { cells: { "form.total": { status: "found", value: 250 } } },
    })
    expect(out.findings.map((f) => f.verdict)).toContain("problem")
    expect(out.reason).toMatch(/\S/)
    expect(await getRun(out.runId)).toMatchObject({
      source: "api",
      mode: "live",
      verdict: "problem",
    })
  })
  it("wants the key of this workflow", async () => {
    const w = await newWorkflow()
    await expectError(await post(w.id, "anything"), 401) // no key was made yet
    const key = await newKey(w.id)
    const other = await newWorkflow()
    const otherKey = await newKey(other.id)
    for (const k of [null, "wrong", `${key}x`, otherKey])
      await expectError(await post(w.id, k), 401)
    await expectError(
      await call(`/workflows/${w.id}/run`, {
        json: { files: [paper()] },
        cookie: await login(),
      }),
      401
    )
    expect(await runs(w.id)).toEqual([])
  })
  it("stops taking the old key when a new one is made", async () => {
    const w = await newWorkflow()
    const old = await newKey(w.id)
    const key = await newKey(w.id)
    expect(key).not.toBe(old)
    await expectError(await post(w.id, old), 401)
    expect((await post(w.id, key)).status).toBe(200)
  })
  it.each(["draft", "paused"] as const)(
    "refuses a workflow that is not live: %s",
    async (status) => {
      const w = await newWorkflow(formDef(), status)
      await expectError(await post(w.id, await newKey(w.id)), 409)
      expect(await runs(w.id)).toEqual([])
    }
  )
  it.each([
    ["no files", {}],
    ["an empty list", { files: [] }],
    ["bad base64", { files: [paper({ base64: "%%%" })] }],
    [
      "a file of another type",
      { files: [paper({ base64: base64(text("just text")) })] },
    ],
    ["an unknown kind of paper", { files: [paper({ document: "passport" })] }],
  ])("refuses %s", async (_, body) => {
    const w = await newWorkflow()
    await expectError(
      await post(w.id, await newKey(w.id), body),
      400,
      413,
      415,
      422
    )
    expect(await runs(w.id)).toEqual([])
  })
  it("returns the first run for the same Idempotency-Key", async () => {
    const w = await newWorkflow()
    const key = await newKey(w.id)
    const send = async (idem: string) => {
      const r = await post(
        w.id,
        key,
        { files: [paper()] },
        { "Idempotency-Key": idem }
      )
      expect([200, 202]).toContain(r.status)
      return ((await r.json()) as { runId: string }).runId
    }
    const first = await send("order-1")
    expect(await send("order-1")).toBe(first)
    const [a, b] = await Promise.all([send("order-2"), send("order-2")])
    expect(a).toBe(b)
    expect(a).not.toBe(first)
    expect(await runs(w.id)).toHaveLength(2)
  })
})
