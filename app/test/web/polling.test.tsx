import { describe, expect, it } from "vitest"
import type { Delivery } from "@shared/types"
import { pollRun, pollRuns } from "@/lib/queries"

describe("how often the page asks again", () => {
  const now = Date.parse("2026-12-29T12:00:00Z")
  const ago = (seconds: number) => new Date(now - seconds * 1000).toISOString()
  const run = (
    status: "queued" | "running" | "done" | "failed",
    age: number,
    deliveries: [Delivery["status"], number][] = []
  ) => ({
    status,
    createdAt: ago(age),
    deliveries: deliveries.map(([s, changed]) => ({
      status: s,
      updatedAt: ago(changed),
    })),
  })
  it("is often while a run works", () => {
    expect(pollRun(run("queued", 2), now)).toBeLessThan(2_000)
    expect(pollRun(run("running", 120), now)).toBeLessThan(2_000)
  })
  it("is seldom for a run that waits for long, but it never stops", () => {
    expect(pollRun(run("queued", 120), now)).toBeGreaterThanOrEqual(15_000)
    expect(pollRun(run("running", 3_600), now)).toBeGreaterThanOrEqual(15_000)
  })
  it("is often just after something was sent, then seldom until the next try", () => {
    expect(pollRun(run("done", 60, [["pending", 3]]), now)).toBeLessThan(2_000)
    expect(
      pollRun(run("done", 600, [["pending", 300]]), now)
    ).toBeGreaterThanOrEqual(15_000)
  })
  it("ends when all is done", () => {
    expect(pollRun(run("done", 60, [["sent", 1]]), now)).toBe(false)
    expect(pollRun(run("failed", 60), now)).toBe(false)
  })
  it("follows the quickest run of a list", () => {
    expect(pollRuns([run("queued", 900), run("running", 5)], now)).toBe(2_000)
    expect(pollRuns([run("queued", 900), run("done", 5)], now)).toBe(15_000)
    expect(pollRuns([run("done", 5)], now)).toBe(false)
    expect(pollRuns(undefined, now)).toBe(false)
  })
})
