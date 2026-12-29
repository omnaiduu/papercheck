import { useState } from "react"
import { useQuery, useSuspenseQuery } from "@tanstack/react-query"
import { Link, createFileRoute } from "@tanstack/react-router"
import { ArrowRightIcon, FileUpIcon, InboxIcon } from "lucide-react"
import { z } from "zod"
import type { Analytics } from "@shared/types"
import { DailyChart, DailyTable } from "@/components/daily-chart"
import { ErrorState, Panel, Section } from "@/components/page"
import { sourceLook } from "@/components/run-list"
import { Formula, RuleLines } from "@/components/understood"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { VerdictBar, parts } from "@/components/verdict"
import { ago, duration, plural } from "@/lib/format"
import { analyticsQuery, workflowQuery } from "@/lib/queries"
import { cn } from "@/lib/utils"

export const Route = createFileRoute("/workflows/$id/")({
  validateSearch: z.object({
    days: z
      .union([z.literal(7), z.literal(30), z.literal(90)])
      .optional()
      .catch(undefined),
  }),
  loaderDeps: ({ search }) => ({ days: search.days ?? 30 }),
  loader: ({ context, params, deps }) =>
    void context.queryClient.prefetchQuery(
      analyticsQuery(params.id, deps.days)
    ),
  component: Overview,
})

function Overview() {
  const { id } = Route.useParams()
  const { days = 30 } = Route.useSearch()
  const navigate = Route.useNavigate()
  const { data: workflow } = useSuspenseQuery(workflowQuery(id))
  const { data, error, refetch, isPlaceholderData } = useQuery(
    analyticsQuery(id, days)
  )
  return (
    <div className="grid gap-10">
      <Section
        title="Live results"
        action={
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
              <ToggleGroupItem
                key={d}
                value={String(d)}
                className="tabular-nums"
              >
                {d} days
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        }
      >
        {error && !data ? (
          <ErrorState error={error} retry={() => void refetch()} />
        ) : !data ? (
          <Skeleton className="h-96 rounded-xl" />
        ) : data.live.total === 0 ? (
          <Panel>
            <Empty className="py-12">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <FileUpIcon />
                </EmptyMedia>
                <EmptyTitle>No live runs in the last {days} days</EmptyTitle>
                <EmptyDescription>
                  Results appear here after the first papers are checked. Test
                  runs are counted further down.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button variant="outline" asChild>
                  <Link to="/workflows/$id/check" params={{ id }}>
                    Check papers
                  </Link>
                </Button>
              </EmptyContent>
            </Empty>
          </Panel>
        ) : (
          <div
            className={cn(
              "transition-opacity",
              isPlaceholderData && "opacity-60"
            )}
          >
            <Results id={id} data={data} />
          </div>
        )}
      </Section>

      <div className="grid gap-10 lg:grid-cols-2 lg:gap-8">
        {data && <TestScore id={id} tests={data.tests} />}
        <Section title="The rule" description={`Version ${workflow.version}`}>
          <Panel className="p-4 sm:p-5">
            <RuleLines lines={workflow.explanation} />
            <div className="mt-3">
              <Formula definition={workflow.definition} />
            </div>
          </Panel>
        </Section>
      </div>
    </div>
  )
}

function Results({ id, data }: { id: string; data: Analytics }) {
  const [asTable, setAsTable] = useState(false)
  const { live } = data
  const sources = Object.entries(data.sources) as [
    keyof Analytics["sources"],
    number,
  ][]
  return (
    <Panel className="overflow-hidden">
      <div className="p-4 sm:p-6">
        <dl className="flex flex-wrap items-end gap-x-10 gap-y-5">
          <div>
            <dt className="text-sm text-muted-foreground">Papers checked</dt>
            <dd className="mt-1 text-4xl font-semibold tracking-tight tabular-nums">
              {live.total}
            </dd>
          </div>
          {parts(live)
            .filter((p) => p.key !== "failed" || p.n > 0)
            .map((p) => {
              return (
                <div key={p.key}>
                  <dt className="flex items-center gap-1.5 text-sm text-muted-foreground">
                    <p.icon className={cn("size-3.5", p.text)} aria-hidden />
                    {p.label}
                  </dt>
                  <dd className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">
                    {p.n}{" "}
                    <span className="text-sm font-normal text-muted-foreground">
                      {Math.round((p.n / live.total) * 100)}%
                    </span>
                  </dd>
                </div>
              )
            })}
        </dl>
        <VerdictBar counts={live} className="mt-5 h-2" />
        <div className="mt-8 flex items-center justify-between">
          <h3 className="text-sm text-muted-foreground">Runs each day</h3>
          <Button
            variant="ghost"
            size="sm"
            className="-mr-2 text-muted-foreground"
            onClick={() => setAsTable(!asTable)}
          >
            {asTable ? "Show as chart" : "Show as table"}
          </Button>
        </div>
        {asTable ? (
          <DailyTable days={data.days} />
        ) : (
          <DailyChart days={data.days} />
        )}
      </div>

      <div className="grid border-t max-md:divide-y md:grid-cols-[1fr_1.4fr] md:divide-x">
        <dl className="grid content-start gap-3.5 p-4 text-sm sm:p-6">
          {data.waitingForReview > 0 ? (
            <Link
              to="/workflows/$id/runs"
              params={{ id }}
              search={{ show: "review" }}
              className="group flex items-center justify-between rounded-lg border border-unsure/25 bg-unsure/8 px-3 py-2.5 outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <dt className="flex items-center gap-2">
                <InboxIcon className="size-4 text-unsure" aria-hidden />
                Waiting for review
              </dt>
              <dd className="flex items-center gap-2 font-medium tabular-nums">
                {data.waitingForReview}
                <ArrowRightIcon
                  className="size-3.5 transition-transform group-hover:translate-x-0.5"
                  aria-hidden
                />
              </dd>
            </Link>
          ) : (
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Waiting for review</dt>
              <dd>None</dd>
            </div>
          )}
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Average time</dt>
            <dd className="font-medium tabular-nums">
              {duration(data.averageMs)}
            </dd>
          </div>
          {sources.map(([key, n]) => {
            const { label, icon: Icon } = sourceLook[key]
            return (
              <div key={key} className="flex justify-between">
                <dt className="flex items-center gap-2 text-muted-foreground">
                  <Icon className="size-3.5" aria-hidden />
                  Sent by {key === "api" ? "API" : label.toLowerCase()}
                </dt>
                <dd className="font-medium tabular-nums">{n}</dd>
              </div>
            )
          })}
        </dl>
        <div className="p-4 sm:p-6">
          <h3 className="text-sm text-muted-foreground">Most common reasons</h3>
          {data.topReasons.length === 0 ? (
            <p className="mt-3 text-sm">Nothing stood in the way of a pass.</p>
          ) : (
            <ul className="mt-3 grid gap-3">
              {data.topReasons.slice(0, 5).map((r) => (
                <li
                  key={r.text}
                  className="grid grid-cols-[2.25rem_1fr] text-sm/6"
                >
                  <span className="font-medium tabular-nums">{r.count}</span>
                  <span className="text-pretty">{r.text}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Panel>
  )
}

function TestScore({ id, tests }: { id: string; tests: Analytics["tests"] }) {
  const ran = tests.right + tests.wrong + tests.unsure + tests.failed
  return (
    <Section
      title="Test accuracy"
      description="From your saved test papers only. Not part of the live results."
    >
      <Panel className="p-4 sm:p-5">
        {tests.total === 0 ? (
          <p className="text-sm/6 text-muted-foreground">
            No test papers yet. Save a few with the right answer, and see how
            often the rule agrees.
          </p>
        ) : (
          <>
            <p className="text-3xl font-semibold tracking-tight tabular-nums">
              {tests.right}{" "}
              <span className="text-base font-normal text-muted-foreground">
                of {ran} right
              </span>
            </p>
            <p className="mt-2 text-sm/6 text-muted-foreground tabular-nums">
              {[
                tests.wrong && `${tests.wrong} wrong`,
                tests.unsure && `${tests.unsure} not sure`,
                tests.failed && `${tests.failed} stopped`,
                tests.total > ran &&
                  `${plural(tests.total - ran, "case")} not run yet`,
              ]
                .filter(Boolean)
                .join(", ") || "Every case agrees with you"}
              {tests.lastRunAt && `. Last run ${ago(tests.lastRunAt)}`}.
            </p>
          </>
        )}
        <Button variant="outline" size="sm" className="mt-4" asChild>
          <Link to="/workflows/$id/tests" params={{ id }}>
            {tests.total ? "Open tests" : "Add a test"}
          </Link>
        </Button>
      </Panel>
    </Section>
  )
}
