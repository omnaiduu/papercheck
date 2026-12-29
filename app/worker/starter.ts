/** Starts runs, also those that were stored when something stopped before the start. Starting twice does nothing. */
import { and, lt, sql } from "drizzle-orm"
import { orm } from "./orm"
import { runs } from "./schema"
import type { RunSummary } from "../shared/types"
import { runnerOf } from "./run"

/** A run starts in the moment after it was stored, so one that waited for this long was forgotten. */
const LATE_MS = 60_000
/** For one turn of the timer. The others follow in the next. */
const AT_ONCE = 20

/** One that cannot be started now does not hold up the others: the timer tries it again. */
export async function startRuns(ids: string[]): Promise<void> {
  await Promise.all(
    ids.map((id) =>
      runnerOf(id)
        .start(id)
        .catch((error: unknown) => console.error("not started", id, error))
    )
  )
}

export const isLate = ({
  status,
  createdAt,
}: Pick<RunSummary, "status" | "createdAt">) =>
  status === "queued" && Date.now() - Date.parse(createdAt) > LATE_MS

export async function startForgotten(env: Env): Promise<void> {
  const results = await orm(env)
    .select({ id: runs.id })
    .from(runs)
    .where(
      and(
        // Written out: with a bound value the index of these runs is not used
        sql`${runs.status} = 'queued'`,
        lt(runs.created_at, new Date(Date.now() - LATE_MS).toISOString())
      )
    )
    .orderBy(runs.created_at)
    .limit(AT_ONCE)
    .all()
  await startRuns(results.map((r) => r.id))
}
