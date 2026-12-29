/** What "today" is in a rule: the day where the person is, kept with the run. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type {
  Action,
  RunDetail,
  RunSummary,
  TestCase,
  WorkflowDefinition,
} from "../../shared/types"
import { setModelForTests } from "../../worker/model"
import {
  asOwner,
  base64,
  call,
  delivered,
  env,
  expectError,
  finished,
  formDef,
  fresh,
  getRun,
  mutate,
  newKey,
  newWorkflow,
  page,
  png,
  query,
  runToEnd,
  scripted,
  setting,
  uploadForm,
  type Upload,
} from "./helpers"

const KOLKATA = "Asia/Kolkata"
/** In Kolkata it is 01:30 on the 29th. */
const EVENING = "2026-12-28T20:00:00Z"
const CERTIFICATE: Upload = { document: "form" }
const validToday = (actions: Action[] = []): WorkflowDefinition =>
  formDef({
    name: "Certificate",
    sentence: "The certificate must still be valid today.",
    fields: [{ name: "form.until", type: "date", description: "valid until" }],
    formula: { ge: [{ field: "form.until" }, { today: true }] },
    actions,
  })
/** The visitor of a browser: keeps the cookie, and says where it is. */
function browser(zone?: string) {
  let cookie: string | undefined
  return async (path: string, init: Parameters<typeof call>[1] = {}) => {
    const r = await call(path, {
      ...init,
      cookie,
      headers: {
        ...(init.headers as Record<string, string> | undefined),
        ...(zone === undefined ? {} : { "X-Time-Zone": zone }),
      },
    })
    cookie = r.headers.get("Set-Cookie")?.split(";")[0] ?? cookie
    return r
  }
}
type Browser = ReturnType<typeof browser>
const make = async (send: Browser, definition = validToday()) => {
  const r = await send(...mutate("workflows.create", { definition }))
  const { id } = (await r.json()) as { id: string }
  await send(...mutate("workflows.setStatus", { id, status: "live" }))
  return id
}
const check = async (send: Browser, id: string) => {
  const r = await send(`/api/workflows/${id}/runs`, {
    method: "POST",
    body: uploadForm([CERTIFICATE], { mode: "live" }),
  })
  expect(r.status, await r.clone().text()).toBe(202)
  return finished(((await r.json()) as RunSummary).id)
}

beforeEach(async () => {
  await fresh()
  await env.DB.batch([
    env.DB.prepare("DELETE FROM settings WHERE key = 'time_zone'"),
    env.DB.prepare("DELETE FROM login_tries"),
  ])
  // Valid until the 28th
  setModelForTests(
    scripted({ read: () => page({ "form.until": "28 Dec 2026" }) })
  )
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(EVENING) })
})
afterEach(() => void vi.useRealTimers())

describe("today for the owner", () => {
  it("is the day in the time zone of the settings", async () => {
    await setting("time_zone", KOLKATA)
    const w = await newWorkflow(validToday())
    expect(await runToEnd(w.id, [CERTIFICATE])).toMatchObject({
      verdict: "problem",
      today: "2026-12-29",
    })
  })
  it("is the UTC day until the owner chooses a time zone", async () => {
    const w = await newWorkflow(validToday())
    expect(await runToEnd(w.id, [CERTIFICATE])).toMatchObject({
      verdict: "pass",
      today: "2026-12-28",
    })
  })
  it("stays with the run when the setting changes later", async () => {
    await setting("time_zone", KOLKATA)
    const w = await newWorkflow(validToday())
    const { id } = await runToEnd(w.id, [CERTIFICATE])
    await setting("time_zone", "America/New_York")
    expect((await getRun(id)).today).toBe("2026-12-29")
  })
  it("is the day the papers were sent, also when the check goes on after midnight", async () => {
    await setting("time_zone", KOLKATA)
    vi.setSystemTime(new Date("2026-12-28T18:29:59Z"))
    setModelForTests(
      scripted({
        read: () => {
          vi.setSystemTime(new Date("2026-12-28T18:30:01Z"))
          return page({ "form.until": "28 Dec 2026" })
        },
      })
    )
    const w = await newWorkflow(validToday())
    expect(await runToEnd(w.id, [CERTIFICATE])).toMatchObject({
      verdict: "pass",
      today: "2026-12-28",
    })
  })
  it("is the UTC day on a run from before this was stored", async () => {
    await setting("time_zone", KOLKATA)
    const w = await newWorkflow(validToday())
    const { id } = await runToEnd(w.id, [CERTIFICATE])
    await env.DB.prepare(
      "UPDATE runs SET today = NULL, time_zone = NULL WHERE id = ?"
    )
      .bind(id)
      .run()
    expect((await getRun(id)).today).toBe("2026-12-28")
  })
  it("is used for papers sent by the API, for tests and for the next workflow", async () => {
    await setting("time_zone", KOLKATA)
    const second = await newWorkflow(validToday())
    const first = await newWorkflow(
      validToday([
        { id: "a", when: ["problem"], type: "workflow", target: second.id },
      ])
    )
    const r = await call(`/workflows/${first.id}/run`, {
      json: {
        files: [{ name: "a.png", base64: base64(png()), document: "form" }],
      },
      headers: { Authorization: `Bearer ${await newKey(first.id)}` },
    })
    const { runId, verdict } = (await r.json()) as {
      runId: string
      verdict: string
    }
    expect(verdict).toBe("problem")
    const { run } = await delivered(runId)
    expect((await finished(run.started[0].id)).today).toBe("2026-12-29")

    const test = (await (
      await asOwner(`/api/workflows/${second.id}/tests`, {
        method: "POST",
        body: uploadForm([CERTIFICATE], { name: "T", expected: "problem" }),
      })
    ).json()) as TestCase
    const again = (await (
      await asOwner(...mutate("tests.run", { id: test.id }))
    ).json()) as RunSummary
    expect((await finished(again.id)).verdict).toBe("problem")
  })
  it("is what the rule chat is told", async () => {
    await setting("time_zone", KOLKATA)
    const model = scripted({
      chat: () => ({ kind: "question", message: "What?", draft: null }),
    })
    setModelForTests(model)
    const json = { messages: [{ role: "user", content: "Valid today" }] }
    await asOwner(...mutate("chat", json))
    await browser("America/New_York")(...mutate("chat", json))
    expect(
      model.calls.map((c) => /Today is (\S+)\./.exec(c.prompt)?.[1])
    ).toEqual(["2026-12-29", "2026-12-28"])
  })
})

describe("today for a visitor", () => {
  it("is the day where the browser is", async () => {
    const [here, there] = [browser(KOLKATA), browser("America/New_York")]
    expect(await check(here, await make(here))).toMatchObject({
      verdict: "problem",
      today: "2026-12-29",
    })
    expect(await check(there, await make(there))).toMatchObject({
      verdict: "pass",
      today: "2026-12-28",
    })
  })
  it.each([undefined, "Mars/Olympus", "+05:30", "way/too/long".repeat(9)])(
    "falls back to the setting when the browser says %s",
    async (zone) => {
      await setting("time_zone", KOLKATA)
      const send = browser(zone)
      expect((await check(send, await make(send))).today).toBe("2026-12-29")
    }
  )
  it("goes on to the next workflow in the same time zone", async () => {
    const send = browser(KOLKATA)
    const second = await make(send)
    const first = await make(
      send,
      validToday([
        { id: "a", when: ["problem"], type: "workflow", target: second },
      ])
    )
    const { run } = await delivered((await check(send, first)).id)
    expect((await finished(run.started[0].id)).today).toBe("2026-12-29")
  })
  it("counts for their tests too", async () => {
    const send = browser(KOLKATA)
    const id = await make(send)
    await send(`/api/workflows/${id}/tests`, {
      method: "POST",
      body: uploadForm([CERTIFICATE], { name: "T", expected: "problem" }),
    })
    const [run] = (await (
      await send(...mutate("tests.runAll", { workflowId: id }))
    ).json()) as RunSummary[]
    expect((await finished(run.id)).verdict).toBe("problem")
  })
  it("never decides for the owner", async () => {
    await setting("time_zone", KOLKATA)
    const w = await newWorkflow(validToday())
    const r = await asOwner(`/api/workflows/${w.id}/runs`, {
      method: "POST",
      body: uploadForm([CERTIFICATE], { mode: "live" }),
      headers: { "X-Time-Zone": "America/New_York" },
    })
    const { id } = (await r.json()) as RunSummary
    expect((await finished(id)).today).toBe("2026-12-29")
  })
  it("tells nobody where they are", async () => {
    const send = browser(KOLKATA)
    const run: RunDetail = await check(send, await make(send))
    expect(JSON.stringify(run)).not.toContain("Kolkata")
  })
})

describe("the setting", () => {
  type Shown = { timeZone: string; approvedSenders: string[] }
  const save = (change: unknown) => asOwner(...mutate("settings.save", change))
  it("can be read and changed without touching the approved senders", async () => {
    await setting("approved_senders", '["boss@company.test"]')
    const before = (await (
      await asOwner(query("settings.get"))
    ).json()) as Shown
    expect(before.timeZone).toBe("UTC")
    const after = (await (await save({ timeZone: KOLKATA })).json()) as Shown
    expect(after).toMatchObject({
      timeZone: KOLKATA,
      approvedSenders: ["boss@company.test"],
    })
    const last = (await (await save({ approvedSenders: [] })).json()) as Shown
    expect(last).toMatchObject({ timeZone: KOLKATA, approvedSenders: [] })
  })
  it("refuses what is not a time zone, and is only for the owner", async () => {
    for (const timeZone of ["Mars/Olympus", "+05:30", ""])
      expect(
        (await expectError(await save({ timeZone }), 422)).message
      ).toMatch(/time zone/)
    await expectError(
      await call(...mutate("settings.save", { timeZone: KOLKATA })),
      401
    )
  })
})
