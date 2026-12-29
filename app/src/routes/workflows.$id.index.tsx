import { Suspense, lazy, useState } from "react"
import {
  noop,
  useInfiniteQuery,
  useQuery,
  useSuspenseQuery,
} from "@tanstack/react-query"
import { Link, createFileRoute } from "@tanstack/react-router"
import { ArrowRightIcon, FileUpIcon, InboxIcon } from "lucide-react"
import { z } from "zod"
import type { Analytics, RunSummary, Workflow } from "@shared/types"
import { LoadError, Nothing, Panel, Section } from "@/components/page"
import { Formula, RuleLines } from "@/components/rule"
import { RunList, sourceLook } from "@/components/run-list"
import { Samples } from "@/components/samples"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { VerdictBar, parts } from "@/components/verdict"
import { ago, day, duration, plural } from "@/lib/format"
import type { RunFilters } from "@/lib/api"
import { analyticsQuery, runsQuery, workflowQuery } from "@/lib/queries"
import { canTry } from "@/lib/samples"
import { cn } from "@/lib/utils"

export const Route = createFileRoute("/workflows/$id/")({
  validateSearch: z.object({
    days: z
      .union([z.literal(7), z.literal(30), z.literal(90)])
      .optional()
      .catch(undefined),
  }),
  loaderDeps: ({ search }) => ({ days: search.days ?? 30 }),
  loader: ({ context: { queryClient }, params, deps }) =>
    void queryClient.query(analyticsQuery(params.id, deps.days)).catch(noop),
  component: Overview,
})

// The chart library is large, and a workflow with little data does not need it.
const StackedChart = lazy(() => import("@/components/stacked-chart"))

/** Fewer days than this say more as a list of runs than as a chart. */
const DAYS_FOR_CHART = 3
const series = [
  { key: "pass", label: "Pass", color: "var(--fill-pass)" },
  { key: "not_sure", label: "Not sure", color: "var(--fill-unsure)" },
  { key: "problem", label: "Problem", color: "var(--fill-problem)" },
  { key: "failed", label: "Stopped", color: "var(--fill-failed)", rare: true },
]

/** Tests have a tab of their own. What visitors send to a workflow of the owner is always a test, so they see all. */
const latestOf = ({ canEdit }: Workflow): RunFilters =>
  canEdit ? { mode: "live" } : {}

function Overview() {
  const { id } = Route.useParams()
  const { days = 30 } = Route.useSearch()
  const { data: workflow } = useSuspenseQuery(workflowQuery(id))
  const { data, error, refetch, isPlaceholderData } = useQuery(
    analyticsQuery(id, days)
  )
  const { canEdit } = workflow
  const latest = useInfiniteQuery(runsQuery(id, latestOf(workflow))).data
    ?.pages[0]
  const samples = canTry(workflow) && (
    <Section
      title="Try a sample"
      description="Choose one, and it is checked against the rule."
    >
      <Samples workflow={workflow} />
    </Section>
  )
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-10 xl:grid-cols-[minmax(0,1fr)_21rem]">
      <div className="grid grid-cols-[minmax(0,1fr)] gap-10">
        {!canEdit && samples}
        {(canEdit || !samples || Boolean(data?.live.total)) && (
          <Section
            title="Results"
            action={
              // Without any result there is nothing to choose a period for
              Boolean(latest?.length || data?.live.total) && (
                <Period days={days} />
              )
            }
          >
            {error && !data ? (
              <LoadError error={error} retry={() => void refetch()} />
            ) : !data ? (
              <Skeleton className="h-96 rounded-xl" />
            ) : data.live.total === 0 ? (
              <Nothing
                icon={FileUpIcon}
                title={
                  latest?.length
                    ? `No results in the last ${days} days`
                    : "No results yet"
                }
                text={
                  latest?.length
                    ? "Choose a longer period, or send a paper."
                    : canEdit
                      ? "Send your first paper to see how it does. Tests are not counted here."
                      : "Send your first paper to see how it does."
                }
              >
                <Button variant="outline" asChild>
                  <Link to="/workflows/$id/check" params={{ id }}>
                    Send papers
                  </Link>
                </Button>
              </Nothing>
            ) : (
              <Results
                id={id}
                data={data}
                canEdit={canEdit}
                className={cn(
                  "transition-opacity",
                  isPlaceholderData && "opacity-60"
                )}
              />
            )}
          </Section>
        )}
        {canEdit && data?.live.total === 0 && samples}
        <Latest id={id} runs={latest?.slice(0, 5) ?? []} />
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-10 md:max-xl:grid-cols-2">
        <Rule workflow={workflow} />
        {data && <TestScore id={id} data={data} canEdit={canEdit} />}
        {data && data.live.total > 0 && <Sources data={data} />}
      </div>
    </div>
  )
}

function Period({ days }: { days: number }) {
  const navigate = Route.useNavigate()
  return (
    <ToggleGroup
      type="single"
      size="sm"
      variant="outline"
      spacing={0}
      aria-label="Period"
      value={String(days)}
      onValueChange={(v) =>
        v &&
        void navigate({
          search: { days: Number(v) as 7 | 30 | 90 },
          replace: true,
        })
      }
    >
      {[7, 30, 90].map((d) => (
        <ToggleGroupItem key={d} value={String(d)} className="tabular-nums">
          {d} days
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

function Results({
  id,
  data: { live, days, topReasons, waitingForReview },
  canEdit,
  className,
}: {
  id: string
  data: Analytics
  canEdit: boolean
  className?: string
}) {
  const [asTable, setAsTable] = useState(false)
  const chart = days.filter((d) => d.total > 0).length >= DAYS_FOR_CHART
  return (
    <Panel className={cn("divide-y overflow-hidden", className)}>
      <div className="p-4 sm:p-6">
        <dl className="flex flex-wrap items-end gap-x-9 gap-y-4">
          <div>
            <dt className="text-sm text-muted-foreground">Checks done</dt>
            <dd className="mt-1 text-4xl font-semibold tracking-tight tabular-nums">
              {live.total.toLocaleString("en")}
            </dd>
          </div>
          {parts(live)
            .filter((p) => p.key !== "failed" || p.n > 0)
            .map((p) => (
              <div key={p.key}>
                <dt className="flex items-center gap-1.5 text-sm text-muted-foreground">
                  <p.icon className={cn("size-3.5", p.text)} aria-hidden />
                  {p.label}
                </dt>
                <dd className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">
                  {p.n.toLocaleString("en")}
                  {/* A percentage of a handful of papers says nothing. */}
                  {live.total >= 10 && (
                    <span className="ml-1.5 text-sm font-normal text-muted-foreground">
                      {Math.round((p.n / live.total) * 100)}%
                    </span>
                  )}
                </dd>
              </div>
            ))}
        </dl>
        <VerdictBar counts={live} className="mt-5 h-2" />
      </div>
      {canEdit && waitingForReview > 0 && (
        <Link
          to="/workflows/$id/runs"
          params={{ id }}
          search={{ show: "review" }}
          className="group flex items-center gap-2.5 bg-unsure/8 px-4 py-3 text-sm outline-none hover:bg-unsure/12 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:px-6"
        >
          <InboxIcon className="size-4 text-unsure" aria-hidden />
          {plural(waitingForReview, "result waits", "results wait")} for you
          <ArrowRightIcon
            className="ml-auto size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5"
            aria-hidden
          />
        </Link>
      )}
      {chart && (
        <div className="p-4 sm:p-6">
          <div className="flex items-center justify-between">
            <h3 className="text-sm text-muted-foreground">Checks each day</h3>
            <Button
              variant="ghost"
              size="sm"
              className="-mr-2 text-muted-foreground"
              onClick={() => setAsTable(!asTable)}
            >
              {asTable ? "Show as chart" : "Show as table"}
            </Button>
          </div>
          <Suspense fallback={<Skeleton className="mt-3 h-60" />}>
            <StackedChart
              title="Day"
              rows={days.map(({ day: key, ...values }) => ({
                key,
                short: day(key),
                long: day(key, true),
                values,
              }))}
              series={series}
              asTable={asTable}
            />
          </Suspense>
        </div>
      )}
      {topReasons.length > 0 && (
        <div className="p-4 sm:p-6">
          <h3 className="text-sm text-muted-foreground">
            Most common problems
          </h3>
          <ul className="mt-2.5 grid gap-2 text-sm/6">
            {topReasons.slice(0, 5).map((r) => (
              <li key={r.text} className="flex justify-between gap-6">
                <span className="min-w-0 text-pretty wrap-anywhere">
                  {r.text}
                </span>
                <span className="shrink-0 text-muted-foreground tabular-nums">
                  {plural(r.count, "time")}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  )
}

function Latest({ id, runs }: { id: string; runs: RunSummary[] }) {
  if (runs.length === 0) return null
  return (
    <Section
      title="Latest results"
      action={
        <Button
          variant="ghost"
          size="sm"
          className="-mr-2 text-muted-foreground"
          asChild
        >
          <Link to="/workflows/$id/runs" params={{ id }}>
            All results
            <ArrowRightIcon data-icon="inline-end" />
          </Link>
        </Button>
      }
    >
      <RunList runs={runs} compact />
    </Section>
  )
}

const Rule = ({ workflow }: { workflow: Workflow }) => (
  <Section
    title="The rule"
    action={
      workflow.canEdit && (
        <span className="text-xs text-muted-foreground">
          Version {workflow.version}
        </span>
      )
    }
  >
    <RuleLines lines={workflow.explanation} />
    <div className="mt-2">
      <Formula definition={workflow.definition} />
    </div>
  </Section>
)

function Sources({ data }: { data: Analytics }) {
  const sources = (
    Object.entries(data.sources) as [keyof Analytics["sources"], number][]
  ).filter(([, n]) => n > 0)
  return (
    <Section title="How papers came in">
      <dl className="grid gap-2.5 text-sm">
        {sources.map(([key, n]) => {
          const { how, icon: Icon } = sourceLook[key]
          return (
            <div key={key} className="flex justify-between">
              <dt className="flex items-center gap-2 text-muted-foreground">
                <Icon className="size-3.5" aria-hidden />
                {how}
              </dt>
              <dd className="tabular-nums">{n}</dd>
            </div>
          )
        })}
        <div className="flex justify-between">
          <dt className="text-muted-foreground">Average time</dt>
          <dd className="tabular-nums">{duration(data.averageMs)}</dd>
        </div>
      </dl>
    </Section>
  )
}

function TestScore({
  id,
  data: { tests },
  canEdit,
}: {
  id: string
  data: Analytics
  canEdit: boolean
}) {
  const ran = tests.right + tests.wrong + tests.unsure + tests.failed
  if (!ran && !canEdit) return null
  const details = [
    tests.wrong && `${tests.wrong} wrong`,
    tests.unsure && `${tests.unsure} not sure`,
    tests.failed && `${tests.failed} stopped`,
    tests.total > ran && `${plural(tests.total - ran, "test")} not run yet`,
  ].filter(Boolean)
  return (
    <Section
      title="Tests"
      action={
        <Button
          variant="ghost"
          size="sm"
          className="-mr-2 text-muted-foreground"
          asChild
        >
          <Link to="/workflows/$id/tests" params={{ id }}>
            {tests.total ? "All tests" : "Add a test"}
            <ArrowRightIcon data-icon="inline-end" />
          </Link>
        </Button>
      }
    >
      {tests.total === 0 ? (
        <p className="text-sm/6 text-muted-foreground">
          Save a few papers with the right answer, and see how often the rule
          agrees.
        </p>
      ) : (
        <>
          {ran > 0 && (
            <p className="text-2xl font-semibold tracking-tight tabular-nums">
              {tests.right}{" "}
              <span className="text-sm font-normal text-muted-foreground">
                of {ran} right
              </span>
            </p>
          )}
          <p className="mt-1 text-sm/6 text-muted-foreground tabular-nums">
            {details.length > 0 && `${details.join(", ")}. `}
            {tests.lastRunAt && `Last run ${ago(tests.lastRunAt)}.`}
          </p>
        </>
      )}
    </Section>
  )
}
