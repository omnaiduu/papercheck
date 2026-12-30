import { and, desc, eq, gte, isNotNull, ne, sql } from "drizzle-orm"
import type { Analytics, Counts, TestRound } from "../shared/types"
import type { Viewer } from "./auth"
import { HAS_ENDED, masked, mayEdit, type StoredWorkflow } from "./db"
import { orm } from "./orm"
import { r, runListed, t, testShown } from "./samples"
import { runs } from "./schema"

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
  const ofThis = eq(r.workflow_id, workflowId)
  const inNumbers = and(ofThis, eq(r.mode, "live"), shown)
  const since = gte(r.created_at, names[0])
  const db = orm(env)
  const [groups, reasons, waiting, tests, rounds] = await db.batch([
    db
      .select({
        day: sql<string>`substr(${r.created_at}, 1, 10)`,
        source: r.source,
        result: sql<
          keyof Counts
        >`CASE ${r.status} WHEN 'failed' THEN 'failed' ELSE ${r.verdict} END`,
        n: sql<number>`count(*)`,
        timed: sql<number>`count(${r.duration_ms})`,
        ms: sql<number>`total(${r.duration_ms})`,
      })
      .from(r)
      .where(and(inNumbers, HAS_ENDED, since))
      .groupBy(sql`1`, sql`2`, sql`3`),
    db
      .select({
        text: sql<string>`${r.reason}`,
        count: sql<number>`count(*)`,
      })
      .from(r)
      .where(
        and(
          inNumbers,
          eq(r.status, "done"),
          ne(r.verdict, "pass"),
          isNotNull(r.reason),
          since
        )
      )
      .groupBy(r.reason)
      .orderBy(sql`2 DESC`, sql`1`)
      .limit(5),
    db
      .select({ n: sql<number>`count(*)` })
      .from(r)
      .where(and(inNumbers, sql`${r.needs_review} = 1`)),
    db
      .select({
        expected: t.expected,
        status: r.status,
        verdict: r.verdict,
        finished_at: r.finished_at,
      })
      .from(t)
      .leftJoin(
        r,
        sql`${r.id} = (SELECT ${r.id} FROM ${runs} r WHERE ${r.test_case_id} = ${t.id} AND ${HAS_ENDED} AND ${shown}
          ORDER BY ${r.created_at} DESC LIMIT 1)`
      )
      .where(
        and(
          eq(t.workflow_id, workflowId),
          eq(t.unmarked, false),
          testShown(viewer)
        )
      ),
    db
      .select({
        at: sql<string>`${r.test_round}`,
        version: sql<number>`max(${r.version})`,
        right: sql<number>`total(${r.verdict} = ${r.expected})`,
        wrong: sql<number>`total(${r.verdict} <> ${r.expected} AND ${r.verdict} <> 'not_sure')`,
        unsure: sql<number>`total(${r.verdict} <> ${r.expected} AND ${r.verdict} = 'not_sure')`,
        failed: sql<number>`total(${r.status} = 'failed')`,
      })
      .from(r)
      // A paper with no right answer is neither right nor wrong
      .where(
        and(ofThis, isNotNull(r.test_round), isNotNull(r.expected), shown)
      )
      .groupBy(r.test_round)
      .having(sql`min(${HAS_ENDED})`)
      .orderBy(desc(r.test_round))
      .limit(ROUNDS),
  ])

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
  for (const g of groups) {
    for (const counts of [live, byDay.get(g.day)]) {
      if (!counts) continue
      counts.total += g.n
      counts[g.result] += g.n
    }
    sources[g.source] += g.n
    ms += g.ms
    timed += g.timed
  }

  const ran = tests.filter((t) => t.status !== null)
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
    waitingForReview: waiting[0].n,
    topReasons: masked(mayEdit(viewer, guest), reasons, definition.actions),
    tests: {
      total: tests.length,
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
    testRounds: (rounds satisfies TestRound[]).reverse(),
  }
}
