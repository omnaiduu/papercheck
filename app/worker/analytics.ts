import type {
  Analytics,
  Counts,
  RunSource,
  TestRound,
  Verdict,
} from "../shared/types"
import type { Viewer } from "./auth"
import { masked, mayEdit, type StoredWorkflow } from "./db"
// Not moved to Drizzle yet: these are the old conditions as text
import { HAS_ENDED } from "./old/db"
import { runListed, testShown } from "./old/samples"

const DAY = 86_400_000
const ROUNDS = 12
const noCounts = (): Counts => ({
  total: 0,
  pass: 0,
  problem: 0,
  not_sure: 0,
  failed: 0,
})

/** Days are UTC days. Only runs that have ended count. */
export async function analytics(
  env: Env,
  viewer: Viewer,
  { id: workflowId, definition, guest }: StoredWorkflow,
  days: number
): Promise<Analytics> {
  const names = Array.from({ length: days }, (_, i) =>
    new Date(Date.now() - (days - 1 - i) * DAY).toISOString().slice(0, 10)
  )
  // The owner sees who used a visitor's workflow, but keeps visitors out of the numbers of their own
  const shown = runListed(viewer, guest ? "all" : false)
  const LIVE = `workflow_id = ?1 AND mode = 'live' AND ${shown}`
  const [groups, reasons, waiting, tests, rounds] = (await env.DB.batch([
    env.DB.prepare(
      `SELECT substr(created_at, 1, 10) AS day, source, CASE status WHEN 'failed' THEN 'failed' ELSE verdict END AS result,
         count(*) AS n, count(duration_ms) AS timed, total(duration_ms) AS ms
       FROM runs r WHERE ${LIVE} AND ${HAS_ENDED} AND created_at >= ?2 GROUP BY 1, 2, 3`
    ).bind(workflowId, names[0]),
    env.DB.prepare(
      `SELECT reason AS text, count(*) AS count FROM runs r
       WHERE ${LIVE} AND status = 'done' AND verdict <> 'pass' AND reason IS NOT NULL AND created_at >= ?2
       GROUP BY reason ORDER BY count DESC, text LIMIT 5`
    ).bind(workflowId, names[0]),
    env.DB.prepare(
      `SELECT count(*) AS n FROM runs r WHERE ${LIVE} AND needs_review = 1`
    ).bind(workflowId),
    env.DB.prepare(
      `SELECT t.expected, r.status, r.verdict, r.finished_at FROM test_cases t LEFT JOIN runs r ON r.id =
         (SELECT r.id FROM runs r WHERE r.test_case_id = t.id AND r.${HAS_ENDED} AND ${shown} ORDER BY r.created_at DESC LIMIT 1)
       WHERE t.workflow_id = ?1 AND ${testShown(viewer)}`
    ).bind(workflowId),
    env.DB.prepare(
      `SELECT test_round AS at, max(version) AS version, total(verdict = expected) AS right,
         total(verdict <> expected AND verdict <> 'not_sure') AS wrong,
         total(verdict <> expected AND verdict = 'not_sure') AS unsure, total(status = 'failed') AS failed
       FROM runs r WHERE workflow_id = ?1 AND test_round IS NOT NULL AND ${shown}
       GROUP BY test_round HAVING min(${HAS_ENDED}) ORDER BY test_round DESC LIMIT ${ROUNDS}`
    ).bind(workflowId),
  ])) as [
    D1Result<{
      day: string
      source: RunSource
      result: keyof Counts
      n: number
      timed: number
      ms: number
    }>,
    D1Result<{ text: string; count: number }>,
    D1Result<{ n: number }>,
    D1Result<{
      expected: Verdict
      status: string | null
      verdict: Verdict | null
      finished_at: string | null
    }>,
    D1Result<TestRound>,
  ]

  const live = noCounts()
  const byDay = new Map(names.map((day) => [day, { day, ...noCounts() }]))
  const sources: Analytics["sources"] = {
    website: 0,
    email: 0,
    api: 0,
    workflow: 0,
  }
  let ms = 0
  let timed = 0
  for (const g of groups.results) {
    for (const counts of [live, byDay.get(g.day)]) {
      if (!counts) continue
      counts.total += g.n
      counts[g.result] += g.n
    }
    sources[g.source] += g.n
    ms += g.ms
    timed += g.timed
  }

  const ran = tests.results.filter((t) => t.status !== null)
  const read = ran.filter((t) => t.status === "done")
  const right = read.filter((t) => t.verdict === t.expected).length
  const unsure = read.filter(
    (t) => t.verdict !== t.expected && t.verdict === "not_sure"
  ).length
  return {
    live,
    days: [...byDay.values()],
    sources,
    averageMs: timed ? Math.round(ms / timed) : null,
    waitingForReview: waiting.results[0].n,
    topReasons: masked(
      mayEdit(viewer, guest),
      reasons.results,
      definition.actions
    ),
    tests: {
      total: tests.results.length,
      right,
      wrong: read.length - right - unsure,
      unsure,
      failed: ran.length - read.length,
      lastRunAt:
        ran
          .map((t) => t.finished_at ?? "")
          .sort()
          .at(-1) || null,
    },
    testRounds: rounds.results.reverse(),
  }
}
