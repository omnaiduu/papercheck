import {
  QueryClient,
  infiniteQueryOptions,
  keepPreviousData,
  queryOptions,
} from "@tanstack/react-query"
import type { Delivery, RunSummary } from "@shared/types"
import { ApiFailure, api, type RunFilters } from "./api"

export const RUNS_PER_PAGE = 50

export function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 15_000,
        // A clear refusal will not change on a second try. A lost connection might.
        retry: (count, error) =>
          count < 2 &&
          (!(error instanceof ApiFailure) ||
            error.status === 0 ||
            error.status >= 500),
      },
    },
  })
}

const UNFINISHED: Record<RunSummary["status"], boolean> = {
  queued: true,
  running: true,
  done: false,
  failed: false,
}
export const unfinished = (run: Pick<RunSummary, "status">) =>
  UNFINISHED[run.status]

const SELDOM = 15_000
/** A run that waited or worked for longer than this is not about to change. */
const QUEUED_LONG = 60_000
const RUNNING_LONG = 600_000
const JUST_SENT = 30_000
type Polled = Pick<RunSummary, "status" | "createdAt">

/** Milliseconds until the next look at these runs, or false when all have ended. */
export function pollRuns(
  runs: Polled[] | undefined,
  now = Date.now(),
  often = 2_000
): number | false {
  const open = (runs ?? []).filter(unfinished)
  if (!open.length) return false
  const isSlow = ({ status, createdAt }: Polled) =>
    now - Date.parse(createdAt) >
    (status === "queued" ? QUEUED_LONG : RUNNING_LONG)
  return open.every(isSlow) ? SELDOM : often
}
/** Also while something is being sent. A failed try waits for minutes or an hour before the next one. */
export function pollRun(
  run: Polled & {
    deliveries: Pick<Delivery, "status" | "updatedAt">[]
  },
  now = Date.now()
): number | false {
  const often = 1_200
  if (unfinished(run)) return pollRuns([run], now, often)
  const waiting = run.deliveries.filter((d) => d.status === "pending")
  if (!waiting.length) return false
  return waiting.some((d) => now - Date.parse(d.updatedAt) < JUST_SENT)
    ? often
    : SELDOM
}

export const healthQuery = queryOptions({
  queryKey: ["health"],
  queryFn: api.health,
  staleTime: Infinity,
})
export const sessionQuery = queryOptions({
  queryKey: ["session"],
  queryFn: api.session,
  staleTime: 60_000,
})
export const workflowsQuery = queryOptions({
  queryKey: ["workflows"],
  queryFn: api.workflows,
})
/** Everything about one workflow sits under ["workflow", id], so one call refreshes it all. */
export const workflowQuery = (id: string) =>
  queryOptions({
    queryKey: ["workflow", id, "detail"],
    queryFn: () => api.workflow(id),
  })
export const analyticsQuery = (id: string, days: number) =>
  queryOptions({
    queryKey: ["workflow", id, "analytics", days],
    queryFn: () => api.analytics(id, days),
    placeholderData: keepPreviousData,
  })
export const testsQuery = (id: string) =>
  queryOptions({
    queryKey: ["workflow", id, "tests"],
    queryFn: () => api.tests(id),
    refetchInterval: (query) =>
      pollRuns(query.state.data?.flatMap((t) => t.lastRun ?? [])),
  })
export const runsQuery = (id: string, filters: RunFilters) =>
  infiniteQueryOptions({
    queryKey: ["workflow", id, "runs", filters],
    queryFn: ({ pageParam }) => api.runs(id, filters, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) =>
      last.length === RUNS_PER_PAGE ? last.at(-1)?.createdAt : undefined,
    refetchInterval: (query) => pollRuns(query.state.data?.pages[0]),
  })
/** Runs that wait for a person, over all workflows. */
export const waitingQuery = queryOptions({
  queryKey: ["waiting"],
  queryFn: api.waiting,
  staleTime: 30_000,
})
export const settingsQuery = queryOptions({
  queryKey: ["settings"],
  queryFn: api.settings,
})
export const emailsQuery = queryOptions({
  queryKey: ["emails"],
  queryFn: api.emails,
})
/** After anything that changes the results of a workflow. */
export const refreshResults = (client: QueryClient, workflowId: string) =>
  Promise.all(
    [
      ["workflow", workflowId],
      workflowsQuery.queryKey,
      waitingQuery.queryKey,
    ].map((queryKey) => client.invalidateQueries({ queryKey }))
  )
export const runQuery = (id: string) =>
  queryOptions({
    queryKey: ["run", id],
    queryFn: () => api.run(id),
    refetchInterval: ({ state: { data } }) => (data ? pollRun(data) : false),
  })
