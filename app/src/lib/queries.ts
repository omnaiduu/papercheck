import {
  QueryClient,
  infiniteQueryOptions,
  keepPreviousData,
  queryOptions,
} from "@tanstack/react-query"
import type { RunSummary } from "@shared/types"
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

export const unfinished = (run: Pick<RunSummary, "status">) =>
  run.status === "queued" || run.status === "running"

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
      query.state.data?.some((t) => t.lastRun && unfinished(t.lastRun))
        ? 1500
        : false,
  })
export const runsQuery = (id: string, filters: RunFilters) =>
  infiniteQueryOptions({
    queryKey: ["workflow", id, "runs", filters],
    queryFn: ({ pageParam }) => api.runs(id, filters, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) =>
      last.length === RUNS_PER_PAGE ? last.at(-1)?.createdAt : undefined,
    refetchInterval: (query) =>
      query.state.data?.pages[0]?.some(unfinished) ? 2000 : false,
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
    refetchInterval: ({ state: { data } }) =>
      data &&
      (unfinished(data) || data.deliveries.some((d) => d.status === "pending"))
        ? 1200
        : false,
  })
