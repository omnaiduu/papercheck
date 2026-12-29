import { beforeEach, describe, expect, it } from "vitest"
import type {
  Analytics,
  RunSummary,
  TestCase,
  WorkflowSummary,
} from "../../shared/types"
import { setModelForTests } from "../../worker/model"
import {
  asOwner,
  call,
  env,
  expectError,
  finished,
  fresh,
  goodForm,
  newWorkflow,
  scripted,
  uploadForm,
  query,
  mutate,
} from "./helpers"

const DAY = 86_400_000
const at = (daysAgo: number) =>
  new Date(Date.now() - daysAgo * DAY).toISOString()
type Row = Partial<
  Record<
    | "mode"
    | "source"
    | "status"
    | "verdict"
    | "reason"
    | "expected"
    | "test_case_id"
    | "test_round",
    string
  >
> & { ago?: number; ms?: number; review?: boolean }
async function add(workflowId: string, rows: Row[]) {
  await env.DB.batch(
    rows.map((r) =>
      env.DB.prepare(
        `INSERT INTO runs (id, workflow_id, version, mode, source, status, verdict, reason, expected, test_case_id, test_round,
      needs_review, created_at, finished_at, duration_ms) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        crypto.randomUUID(),
        workflowId,
        r.mode ?? "live",
        r.source ?? "website",
        r.status ?? "done",
        r.verdict ?? null,
        r.reason ?? null,
        r.expected ?? null,
        r.test_case_id ?? null,
        r.test_round ?? null,
        r.review ? 1 : 0,
        at(r.ago ?? 0),
        at(r.ago ?? 0),
        r.ms ?? 1000
      )
    )
  )
}
const get = async (id: string, days?: number) => {
  const r = await asOwner(query("workflows.analytics", { id, days }))
  expect(r.status).toBe(200)
  return (await r.json()) as Analytics
}
beforeEach(fresh)

describe("analytics", () => {
  it("counts live runs by result, day and source", async () => {
    const { id } = await newWorkflow()
    await add(id, [
      { verdict: "pass", reason: "All good.", ms: 1000 },
      { verdict: "pass", reason: "All good.", source: "api", ms: 3000 },
      {
        verdict: "problem",
        reason: "Too much was billed.",
        source: "email",
        ago: 2,
        ms: 2000,
      },
      { verdict: "problem", reason: "Too much was billed.", ago: 2, ms: 2000 },
      {
        verdict: "not_sure",
        reason: "The total cannot be read.",
        ago: 6,
        ms: 2000,
        review: true,
      },
      { status: "failed", ago: 2, ms: 2000, review: true },
      { verdict: "pass", ago: 40, ms: 2000 },
    ])
    const a = await get(id, 7)
    expect(a.live).toEqual({
      total: 6,
      pass: 2,
      problem: 2,
      not_sure: 1,
      failed: 1,
    })
    expect(a.sources).toEqual({
      website: 4,
      email: 1,
      api: 1,
      workflow: 0,
    })
    expect(a.averageMs).toBe(2000)
    expect(a.waitingForReview).toBe(2)
    expect(a.topReasons[0]).toEqual({ text: "Too much was billed.", count: 2 })
    expect(a.topReasons.map((r) => r.text)).not.toContain("All good.")
    expect(a.days.map((d) => d.day)).toEqual(
      [6, 5, 4, 3, 2, 1, 0].map((n) => at(n).slice(0, 10))
    )
    expect(a.days.map((d) => d.total)).toEqual([1, 0, 0, 0, 3, 0, 2])
    expect(a.days[4]).toMatchObject({
      pass: 0,
      problem: 2,
      not_sure: 0,
      failed: 1,
    })
    expect(a.days[5]).toMatchObject({
      total: 0,
      pass: 0,
      problem: 0,
      not_sure: 0,
      failed: 0,
    })
  })
  it("keeps test runs and other workflows apart", async () => {
    const { id } = await newWorkflow()
    const other = await newWorkflow()
    const cases = ["right", "wrong", "unsure", "failed"].map(
      (n) => `${id}-${n}`
    )
    await env.DB.batch(
      cases.map((c) =>
        env.DB.prepare(
          "INSERT INTO test_cases (id, workflow_id, name, expected, files, created_at) VALUES (?, ?, ?, 'pass', '[]', ?)"
        ).bind(c, id, c, at(1))
      )
    )
    const test = { mode: "test", expected: "pass" }
    await add(id, [
      { verdict: "pass" },
      { ...test, test_case_id: cases[0], verdict: "pass", ago: 1 },
      {
        ...test,
        test_case_id: cases[1],
        verdict: "problem",
        reason: "A test reason.",
        ago: 1,
      },
      { ...test, test_case_id: cases[2], verdict: "not_sure", ago: 1 },
      { ...test, test_case_id: cases[3], status: "failed" },
    ])
    await add(other.id, [{ verdict: "problem", reason: "Of the other one." }])
    const a = await get(id)
    expect(a.live).toEqual({
      total: 1,
      pass: 1,
      problem: 0,
      not_sure: 0,
      failed: 0,
    })
    expect(a.days.reduce((n, d) => n + d.total, 0)).toBe(1)
    expect(a.topReasons).toEqual([])
    expect(a.waitingForReview).toBe(0)
    expect(a.tests).toMatchObject({
      total: 4,
      right: 1,
      wrong: 1,
      unsure: 1,
      failed: 1,
    })
    expect(a.tests.lastRunAt!.slice(0, 10)).toBe(at(0).slice(0, 10))
    const list = (await (
      await asOwner(query("workflows.list"))
    ).json()) as WorkflowSummary[]
    expect(list.find((x) => x.id === id)!.counts).toEqual(a.live)
  })
  it("counts each round of tests, oldest first, without what still runs", async () => {
    const { id } = await newWorkflow()
    const test = { mode: "test", expected: "pass", test_case_id: `${id}-1` }
    const [first, second, third] = [at(2), at(1), at(0)]
    await add(id, [
      { ...test, test_round: second, verdict: "pass" },
      { ...test, test_round: second, verdict: "problem" },
      { ...test, test_round: second, verdict: "not_sure" },
      { ...test, test_round: second, status: "failed" },
      { ...test, test_round: first, verdict: "pass", ago: 2 },
      { ...test, test_round: third, verdict: "pass" },
      { ...test, test_round: third, status: "running" },
      // One test run by itself, and a live run
      { ...test, verdict: "pass" },
      { verdict: "pass" },
    ])
    const none = { right: 0, wrong: 0, unsure: 0, failed: 0 }
    expect((await get(id)).testRounds).toEqual([
      { at: first, version: 1, ...none, right: 1 },
      { at: second, version: 1, right: 1, wrong: 1, unsure: 1, failed: 1 },
    ])
  })
  it("keeps the last rounds only, and counts not sure as right when it was the right answer", async () => {
    const { id } = await newWorkflow()
    const rounds = Array.from({ length: 14 }, (_, i) => at(20 - i))
    await add(
      id,
      rounds.map((test_round) => ({
        mode: "test",
        expected: "not_sure",
        verdict: "not_sure",
        test_round,
      }))
    )
    const { testRounds } = await get(id)
    expect(testRounds.map((r) => r.at)).toEqual(rounds.slice(-12))
    expect(testRounds.every((r) => r.right === 1 && r.unsure === 0)).toBe(true)
  })
  it("makes one round of all tests that are run together, and none of a single one", async () => {
    setModelForTests(scripted({ read: goodForm }))
    const { id } = await newWorkflow()
    const tests: string[] = []
    for (const expected of ["pass", "problem"]) {
      const form = uploadForm([{ document: "form" }], { name: "T", expected })
      const saved = await asOwner(`/api/workflows/${id}/tests`, {
        method: "POST",
        body: form,
      })
      tests.push(((await saved.json()) as TestCase).id)
    }
    const press = async (button: ReturnType<typeof mutate>) => {
      const r = await asOwner(...button)
      const started = [(await r.json()) as RunSummary | RunSummary[]].flat()
      for (const run of started) await finished(run.id)
    }
    await press(mutate("tests.run", { id: tests[0] }))
    expect((await get(id)).testRounds).toEqual([])
    await press(mutate("tests.runAll", { workflowId: id }))
    expect((await get(id)).testRounds).toMatchObject([
      { version: 1, right: 1, wrong: 1, unsure: 0, failed: 0 },
    ])
  })
  it("cuts days at midnight UTC", async () => {
    const { id } = await newWorkflow()
    await add(id, [
      { verdict: "pass" },
      { verdict: "pass" },
      { verdict: "pass" },
    ])
    const { results } = await env.DB.prepare(
      "SELECT id FROM runs WHERE workflow_id = ?"
    )
      .bind(id)
      .all<{ id: string }>()
    const times = [
      `${at(2).slice(0, 10)}T23:59:59.999Z`,
      `${at(1).slice(0, 10)}T00:00:00.000Z`,
      `${at(1).slice(0, 10)}T23:59:59.999Z`,
    ]
    for (const [i, time] of times.entries())
      await env.DB.prepare("UPDATE runs SET created_at = ? WHERE id = ?")
        .bind(time, results[i].id)
        .run()
    expect((await get(id, 2)).days.map((d) => d.total)).toEqual([2, 0])
    expect((await get(id, 2)).live.total).toBe(2)
    expect((await get(id, 3)).days.map((d) => d.total)).toEqual([1, 2, 0])
  })
  it("is empty but complete for a new workflow", async () => {
    const { id } = await newWorkflow()
    const a = await get(id)
    expect(a.days).toHaveLength(30)
    expect(a).toMatchObject({
      live: { total: 0 },
      averageMs: null,
      waitingForReview: 0,
      topReasons: [],
      tests: { total: 0, lastRunAt: null },
    })
    await expectError(
      await call(query("workflows.analytics", { id: "nothing" })),
      404
    )
  })
})
