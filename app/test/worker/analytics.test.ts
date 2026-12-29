import { beforeEach, describe, expect, it } from "vitest"
import type { Analytics, WorkflowSummary } from "../../shared/types"
import { asOwner, call, env, expectError, fresh, newWorkflow } from "./helpers"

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
    | "test_case_id",
    string
  >
> & { ago?: number; ms?: number; review?: boolean }
async function add(workflowId: string, rows: Row[]) {
  await env.DB.batch(
    rows.map((r) =>
      env.DB.prepare(
        `INSERT INTO runs (id, workflow_id, version, mode, source, status, verdict, reason, expected, test_case_id, needs_review,
      created_at, finished_at, duration_ms) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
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
        r.review ? 1 : 0,
        at(r.ago ?? 0),
        at(r.ago ?? 0),
        r.ms ?? 1000
      )
    )
  )
}
const get = async (id: string, q = "") => {
  const r = await asOwner(`/api/workflows/${id}/analytics${q}`)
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
    const a = await get(id, "?days=7")
    expect(a.live).toEqual({
      total: 6,
      pass: 2,
      problem: 2,
      not_sure: 1,
      failed: 1,
    })
    expect(a.sources).toEqual({ website: 4, email: 1, api: 1 })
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
      await asOwner("/api/workflows")
    ).json()) as WorkflowSummary[]
    expect(list.find((x) => x.id === id)!.counts).toEqual(a.live)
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
    expect((await get(id, "?days=2")).days.map((d) => d.total)).toEqual([2, 0])
    expect((await get(id, "?days=2")).live.total).toBe(2)
    expect((await get(id, "?days=3")).days.map((d) => d.total)).toEqual([
      1, 2, 0,
    ])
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
    await expectError(await call("/api/workflows/nothing/analytics"), 404)
  })
})
