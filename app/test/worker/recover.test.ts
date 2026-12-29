/** A run that is stored but was never started, because something stopped in between, starts by itself. */
import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { RunSummary } from "../../shared/types"
import worker from "../../worker/index"
import { findWorkflow } from "../../worker/db"
import { createRun } from "../../worker/intake"
import { setModelForTests } from "../../worker/model"
import { RunRunner } from "../../worker/run"
import {
  asOwner,
  call,
  catchMail,
  delivered,
  env,
  finished,
  formDef,
  fresh,
  getRun,
  goodForm,
  mutate,
  newKey,
  newWorkflow,
  pause,
  png,
  query,
  runner,
  scripted,
  today,
  uploadForm,
  webhook,
} from "./helpers"

const HOUR = 3_600_000
const cron = () => worker.scheduled({} as ScheduledController, env)
const mailing = () =>
  formDef({
    actions: [webhook({ type: "email", target: "boss@company.test" })],
  })
const paper = () => ({
  name: "a.png",
  document: "form",
  file: new Blob([png()]),
})
const used = () =>
  env.DB.prepare("SELECT pages FROM usage WHERE day = ?")
    .bind(today())
    .first<number>("pages")
/** As if the run was made this long ago. */
const age = (id: string, ms: number) =>
  env.DB.prepare("UPDATE runs SET created_at = ? WHERE id = ?")
    .bind(new Date(Date.now() - ms).toISOString(), id)
    .run()
/** Stored, and then everything stopped. */
async function stored(workflowId: string, dedupeKey?: string) {
  const workflow = (await findWorkflow(env, workflowId))!
  const how = { workflow, mode: "live", source: "website", dedupeKey } as const
  return createRun(env, [paper()], how)
}
async function take(
  id: string,
  workflowId: string,
  bytes = png(),
  dedupeKey: string | null = null
) {
  const { body, headers } = new Response(
    uploadForm([{ document: "form", bytes }], { mode: "live" })
  )
  return (runner(id) as unknown as RunRunner).takeRequest(
    { body: body!, type: headers.get("Content-Type")! },
    { id, workflowId, source: "website", by: null, dedupeKey }
  )
}
const alarmOf = (id: string) =>
  runInDurableObject(runner(id), (_, state) => state.storage.getAlarm())

let model: ReturnType<typeof scripted>
beforeEach(async () => {
  await fresh()
  model = scripted({ read: goodForm })
  setModelForTests(model)
  // Runs that other tests left behind
  await env.DB.prepare("DELETE FROM runs WHERE status = 'queued'").run()
})
afterEach(() => void vi.restoreAllMocks())

describe("an upload whose object stops between storing and starting", () => {
  it("is checked by itself, once, with one email and its pages counted once", async () => {
    const mail = catchMail()
    const w = await newWorkflow(mailing())
    const id = "crashed-before-start"
    await runInDurableObject(runner(id), (object, state) => {
      ;(object as unknown as RunRunner).start = async () => state.abort("crash")
    })
    await expect(take(id, w.id)).rejects.toThrow()
    expect(await getRun(id)).toMatchObject({ status: "queued" })
    expect(model.calls).toHaveLength(0)
    const alarm = await alarmOf(id)
    expect(alarm! - Date.now()).toBeGreaterThan(30_000)
    expect(alarm! - Date.now()).toBeLessThan(61_000)

    expect(await runDurableObjectAlarm(runner(id))).toBe(true)
    const { run } = await delivered(id)
    expect(run).toMatchObject({ status: "done", verdict: "pass" })
    await age(id, 2 * 60_000)
    await cron()
    await pause(100)
    expect(model.calls).toHaveLength(1)
    expect(mail).toHaveLength(1)
    expect(await used()).toBe(1)
  })
  it("starts at once when nothing goes wrong", async () => {
    const w = await newWorkflow()
    const id = "ordinary-start"
    expect(await take(id, w.id)).toEqual({ runId: id })
    for (let i = 0; i < 200 && !model.calls.length; i++) await pause(10)
    expect(model.calls).toHaveLength(1)
    expect((await finished(id)).verdict).toBe("pass")
  })
  it("leaves nothing waiting when the papers are refused or belong to an earlier run", async () => {
    const w = await newWorkflow()
    const refused = new TextEncoder().encode("not a picture")
    expect(await take("refused-upload", w.id, refused)).toHaveProperty(
      "refused"
    )
    expect(await alarmOf("refused-upload")).toBeNull()
    await take("first-of-key", w.id, png(), "same")
    expect(await take("second-of-key", w.id, png(), "same")).toEqual({
      runId: "first-of-key",
    })
    expect(await alarmOf("second-of-key")).toBeNull()
    await finished("first-of-key")
    expect(model.calls).toHaveLength(1)
  })
  it("is one run when the database stored it but its answer was lost", async () => {
    const w = await newWorkflow()
    const workflow = (await findWorkflow(env, w.id))!
    const DB = {
      prepare: (sql: string) => env.DB.prepare(sql),
      batch: async (list: D1PreparedStatement[]) => {
        await env.DB.batch(list)
        throw new Error("connection lost")
      },
    }
    const id = await createRun(
      { ...env, DB, FILES: env.FILES } as unknown as Env,
      [paper()],
      { id: "answer-lost", workflow, mode: "live", source: "website" }
    )
    expect(id).toBe("answer-lost")
    expect(await used()).toBe(1)
    expect((await getRun(id)).files).toHaveLength(1)
  })
})

describe("the timer", () => {
  it("starts a run that has waited for more than a minute, and no other", async () => {
    const mail = catchMail()
    const w = await newWorkflow(mailing())
    const [old, young] = [await stored(w.id), await stored(w.id)]
    await age(old, 2 * 60_000)
    await Promise.all([cron(), cron()])
    expect((await delivered(old)).run.verdict).toBe("pass")
    await cron()
    await pause(100)
    expect(model.calls).toHaveLength(1)
    expect(mail).toHaveLength(1)
    expect(await used()).toBe(2)
    expect(
      await env.DB.prepare("SELECT status FROM runs WHERE id = ?")
        .bind(young)
        .first("status")
    ).toBe("queued")
  })
  it("goes on with the others when one cannot be started", async () => {
    const w = await newWorkflow()
    const [bad, good] = [await stored(w.id), await stored(w.id)]
    await age(bad, 3 * 60_000)
    await age(good, 2 * 60_000)
    vi.spyOn(console, "error").mockImplementation(() => {})
    vi.spyOn(RunRunner.prototype, "start").mockRejectedValueOnce(
      new Error("no room")
    )
    await cron()
    expect((await finished(good)).status).toBe("done")
    await cron()
    expect((await finished(bad)).status).toBe("done")
    expect(model.calls).toHaveLength(2)
  })
  it("also works when deleting the old things of visitors fails", async () => {
    const w = await newWorkflow()
    const id = await stored(w.id)
    await age(id, 2 * 60_000)
    await env.DB.prepare("INSERT INTO trash VALUES ('stuck-file-id')").run()
    const FILES = {
      delete: async () => {
        throw new Error("storage is down")
      },
    }
    await expect(
      worker.scheduled(
        {} as ScheduledController,
        {
          ...env,
          FILES,
        } as unknown as Env
      )
    ).rejects.toThrow("storage is down")
    expect((await finished(id)).status).toBe("done")
    await env.DB.prepare("DELETE FROM trash").run()
  })
  it("deletes the run of a visitor after 24 hours instead of starting it", async () => {
    const made = await call(
      ...mutate("workflows.create", { definition: formDef() })
    )
    const cookie = made.headers.get("Set-Cookie")!.split(";")[0]
    const { id: workflowId } = (await made.json()) as { id: string }
    const workflow = (await findWorkflow(env, workflowId))!
    const id = await createRun(env, [paper()], {
      workflow: { ...workflow, status: "live" },
      mode: "live",
      source: "website",
      by: { guest: workflow.guest!, network: "n" },
    })
    const file = (await getRun(id)).files[0].id
    expect(await env.FILES.head(`papers/${file}`)).not.toBeNull()
    await age(id, 25 * HOUR)
    await cron()
    await pause(100)
    expect((await call(query("runs.get", { id }), { cookie })).status).toBe(404)
    expect(await env.FILES.head(`papers/${file}`)).toBeNull()
    expect(model.calls).toHaveLength(0)
  })
})

describe("looking at a run", () => {
  it("starts it when it has waited for more than a minute", async () => {
    const w = await newWorkflow()
    const id = await stored(w.id)
    await getRun(id)
    await pause(100)
    expect((await getRun(id)).status).toBe("queued")
    await age(id, 2 * 60_000)
    await Promise.all([getRun(id), getRun(id)])
    expect((await finished(id)).verdict).toBe("pass")
    expect(model.calls).toHaveLength(1)
  })
  it("starts it also when a program looks with its key", async () => {
    const w = await newWorkflow()
    const id = await stored(w.id)
    await age(id, 2 * 60_000)
    const headers = { Authorization: `Bearer ${await newKey(w.id)}` }
    expect((await call(`/api/runs/${id}`, { headers })).status).toBe(200)
    for (let i = 0; i < 200 && !model.calls.length; i++) await pause(10)
    expect(model.calls).toHaveLength(1)
    await finished(id)
  })
})

describe("Run all", () => {
  it("starts the other tests when one start fails, and that one follows later", async () => {
    const w = await newWorkflow()
    for (const name of ["One", "Two", "Three"])
      await asOwner(`/api/workflows/${w.id}/tests`, {
        method: "POST",
        body: uploadForm([{ document: "form" }], { name, expected: "pass" }),
      })
    vi.spyOn(console, "error").mockImplementation(() => {})
    vi.spyOn(RunRunner.prototype, "start").mockRejectedValueOnce(
      new Error("no room")
    )
    const r = await asOwner(...mutate("tests.runAll", { workflowId: w.id }))
    expect(r.status).toBe(200)
    const runs = (await r.json()) as RunSummary[]
    expect(runs).toHaveLength(3)
    const queued = async () => {
      const { results } = await env.DB.prepare(
        "SELECT id FROM runs WHERE workflow_id = ? AND status = 'queued'"
      )
        .bind(w.id)
        .all<{ id: string }>()
      return results.map((q) => q.id)
    }
    for (let i = 0; i < 200 && (await queued()).length > 1; i++) await pause(10)
    const [left] = await queued()
    expect(left).toBeTruthy()
    await age(left, 2 * 60_000)
    await cron()
    for (const run of runs)
      expect((await finished(run.id)).verdict).toBe("pass")
    expect(model.calls).toHaveLength(3)
    expect(await used()).toBe(3)
  })
})
