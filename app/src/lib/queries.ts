import {
  QueryClient,
  keepPreviousData,
  queryOptions,
} from "@tanstack/react-query"
import {
  createTRPCOptionsProxy,
  type TRPCQueryKey,
} from "@trpc/tanstack-react-query"
import type { Delivery, RunSummary } from "@shared/types"
import type { AppRouter } from "../../worker/trpc/router"
import { ApiFailure, api, type RunFilters } from "./api"
import { client } from "./trpc"

declare module "@tanstack/react-query" {
  interface Register {
    /** A key written by hand would match nothing and refresh nothing, so it does not compile. */
    queryKey: readonly ["health"] | TRPCQueryKey
  }
}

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
  queryKey: ["health"] as const,
  queryFn: api.health,
  staleTime: Infinity,
})

/** The keys of the cache come from tRPC: the name of the call and its input. */
const trpc = createTRPCOptionsProxy<AppRouter>({
  client,
  // Never used: tRPC needs it only for streams, and there are none. The pages get theirs from makeQueryClient
  queryClient: new QueryClient(),
})
export const sessionQuery = trpc.session.get.queryOptions(undefined, {
  staleTime: 60_000,
})
export const workflowsQuery = trpc.workflows.list.queryOptions()
export const workflowQuery = (id: string) =>
  trpc.workflows.get.queryOptions({ id })
export const analyticsQuery = (id: string, days: number) =>
  trpc.workflows.analytics.queryOptions(
    { id, days },
    { placeholderData: keepPreviousData }
  )
export const testsQuery = (id: string) =>
  trpc.tests.list.queryOptions(
    { workflowId: id },
    {
      refetchInterval: (query) =>
        pollRuns(query.state.data?.flatMap((t) => t.lastRun ?? [])),
    }
  )
/** The example papers of a rule with what was read from them. */
export const examplesQuery = (id: string) =>
  trpc.tests.examples.queryOptions({ workflowId: id })
export const runsQuery = (id: string, filters: RunFilters) =>
  trpc.runs.list.infiniteQueryOptions(
    { workflowId: id, ...filters },
    {
      getNextPageParam: (last) =>
        last.length === RUNS_PER_PAGE ? last.at(-1)?.createdAt : undefined,
      refetchInterval: (query) => pollRuns(query.state.data?.pages[0]),
    }
  )
/** Runs that wait for a person, over all workflows. */
export const waitingQuery = trpc.runs.list.queryOptions(
  { review: true },
  { staleTime: 30_000 }
)
export const settingsQuery = trpc.settings.get.queryOptions()
export const emailsQuery = trpc.emails.log.queryOptions()

/** Everything that is kept about one workflow, but its single runs. */
const aboutWorkflow = (id: string) => [
  workflowQuery(id).queryKey,
  trpc.workflows.analytics.queryKey({ id }),
  trpc.tests.list.queryKey({ workflowId: id }),
  trpc.tests.examples.queryKey({ workflowId: id }),
  trpc.runs.list.infiniteQueryKey({ workflowId: id }),
]
export const refreshWorkflow = (client: QueryClient, id: string) =>
  Promise.all(
    aboutWorkflow(id).map((queryKey) => client.invalidateQueries({ queryKey }))
  )
export const forgetWorkflow = (client: QueryClient, id: string) =>
  aboutWorkflow(id).forEach((queryKey) => client.removeQueries({ queryKey }))
/** After anything that changes the results of a workflow. */
export const refreshResults = (client: QueryClient, workflowId: string) =>
  Promise.all([
    refreshWorkflow(client, workflowId),
    client.invalidateQueries({ queryKey: workflowsQuery.queryKey }),
    client.invalidateQueries({ queryKey: waitingQuery.queryKey }),
  ])
export const runQuery = (id: string) =>
  trpc.runs.get.queryOptions(
    { id },
    {
      refetchInterval: ({ state: { data } }) => (data ? pollRun(data) : false),
    }
  )
