import { useState } from "react"
import { useQuery, useSuspenseQuery } from "@tanstack/react-query"
import { Link, createFileRoute } from "@tanstack/react-router"
import { InboxIcon, PlusIcon } from "lucide-react"
import type { WorkflowSummary } from "@shared/types"
import { FirstLook } from "@/components/first-look"
import { useOwner } from "@/components/owner"
import { Page, PageHeader } from "@/components/page"
import { Button } from "@/components/ui/button"
import { Counted, StatusLabel, VerdictBar } from "@/components/verdict"
import { plural } from "@/lib/format"
import { waitingQuery, workflowsQuery } from "@/lib/queries"
import { canUse, easiestFirst, hasSamples } from "@/lib/samples"

export const Route = createFileRoute("/")({
  loader: async ({ context }) => {
    // oxlint-disable-next-line typescript/no-deprecated -- the new call would keep the data "static"
    await context.queryClient.ensureQueryData(workflowsQuery)
    return { crumbs: [{ label: "Workflows", to: "/" }] }
  },
  head: () => ({ meta: [{ title: "Workflows · Papercheck" }] }),
  component: Workflows,
})

function Workflows() {
  const { owner } = useOwner()
  const { data: workflows } = useSuspenseQuery(workflowsQuery)
  const { data: waiting = [] } = useQuery({
    ...waitingQuery,
    enabled: owner,
  })
  if (workflows.length === 0) return <FirstWorkflow />
  const rows = (owner ? workflows : easiestFirst(workflows))
    .map((workflow) => ({
      workflow,
      waiting: waiting.filter((r) => r.workflowId === workflow.id).length,
    }))
    .sort((a, b) => b.waiting - a.waiting)
  const mine = rows.filter(
    ({ workflow: w }) => w.canEdit && w.madeBy !== "owner"
  )
  const visitors = rows.filter(({ workflow: w }) => w.madeBy === "visitor")
  const others = owner ? visitors : visitors.filter((r) => !mine.includes(r))
  const owners = rows.filter(({ workflow: w }) => w.madeBy === "owner")
  return (
    <Page>
      {owner ? (
        <PageHeader
          title="Workflows"
          description="Each one is a rule in your own words, and the papers it checks."
          actions={
            <Button size="lg" asChild>
              <Link to="/workflows/new">
                <PlusIcon data-icon="inline-start" />
                New workflow
              </Link>
            </Button>
          }
        />
      ) : (
        <FirstLook workflows={workflows} />
      )}
      {!owner && <Rows title="Yours" rows={mine} />}
      <Rows title={owner ? null : "Workflows to try"} rows={owners} />
      {/* Anyone can make one, so only the newest are open. The server sends them newest first. */}
      <Rows title="Made by visitors" rows={others} first={3} />
    </Page>
  )
}

function Rows({
  title,
  rows,
  first = Infinity,
}: {
  title: string | null
  rows: { workflow: WorkflowSummary; waiting: number }[]
  /** How many are shown before the person asks for all. */
  first?: number
}) {
  const [all, setAll] = useState(false)
  if (rows.length === 0) return null
  return (
    <section className="mt-8">
      {title && (
        <h2 className="mb-3 text-sm font-medium text-muted-foreground">
          {title}
        </h2>
      )}
      <ul className="divide-y rounded-xl border bg-card">
        {(all ? rows : rows.slice(0, first)).map((row) => (
          <Row key={row.workflow.id} {...row} />
        ))}
      </ul>
      {rows.length > first && (
        <Button
          variant="outline"
          className="mt-3"
          aria-expanded={all}
          onClick={() => setAll(!all)}
        >
          {all ? "Show fewer" : "Show all"}
        </Button>
      )}
    </section>
  )
}

function Row({
  workflow: w,
  waiting,
}: {
  workflow: WorkflowSummary
  waiting: number
}) {
  return (
    // The name is the link for the whole row. Other links lie above it.
    <li className="relative grid items-center gap-x-10 gap-y-4 p-4 transition-colors first:rounded-t-xl last:rounded-b-xl hover:bg-muted/40 sm:p-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h3 className="min-w-0 font-medium">
            <Link
              to="/workflows/$id"
              params={{ id: w.id }}
              className="block break-words outline-none after:absolute after:inset-0 after:rounded-[inherit] focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
            >
              {w.name}
            </Link>
          </h3>
          {(w.canEdit || w.status !== "live") && (
            <StatusLabel status={w.status} />
          )}
          {waiting > 0 && (
            <Link
              to="/workflows/$id/runs"
              params={{ id: w.id }}
              search={{ show: "review" }}
              className="relative inline-flex h-6 items-center gap-1.5 rounded-full border border-unsure/25 bg-unsure/10 px-2 text-xs font-medium text-unsure outline-none hover:border-unsure/50 focus-visible:ring-2 focus-visible:ring-ring"
            >
              <InboxIcon className="size-3.5" aria-hidden />
              {waiting} {waiting === 1 ? "needs" : "need"} review
            </Link>
          )}
        </div>
        <p className="mt-1 line-clamp-3 max-w-[68ch] text-sm/6 text-muted-foreground sm:line-clamp-2">
          {w.sentence}
        </p>
      </div>
      {w.canEdit && w.counts.total > 0 ? (
        <div>
          <p className="sr-only">{plural(w.counts.total, "result")}</p>
          <VerdictBar counts={w.counts} />
          <Counted counts={w.counts} className="mt-2.5" />
        </div>
      ) : canUse(w) ? (
        <Button
          variant="outline"
          className="relative w-fit lg:justify-self-end"
          asChild
        >
          {!w.canEdit && w.madeBy === "owner" && hasSamples(w.name) ? (
            <Link to="/workflows/$id" params={{ id: w.id }}>
              See samples
            </Link>
          ) : (
            <Link to="/workflows/$id/check" params={{ id: w.id }}>
              Send papers
            </Link>
          )}
        </Button>
      ) : null}
    </li>
  )
}

const steps = [
  [
    "Write the rule",
    "Say in plain English what makes a paper right. Any kind of paper: a form, a contract, a receipt.",
  ],
  [
    "Approve what was understood",
    "You see the rule in short lines and a few worked examples. Nothing runs before you approve.",
  ],
  [
    "Send papers",
    "Drop files here, or send them by email. Each one comes back as pass, problem or not sure.",
  ],
]
function FirstWorkflow() {
  return (
    <Page className="max-w-3xl sm:py-16">
      <h1 className="text-3xl font-semibold tracking-tight">
        Check papers against a rule you write yourself
      </h1>
      <ol className="mt-10 grid gap-7">
        {steps.map(([title, text], i) => (
          <li key={title} className="grid grid-cols-[2rem_1fr] gap-3">
            <span className="grid size-7 place-items-center rounded-full border text-xs font-medium text-muted-foreground tabular-nums">
              {i + 1}
            </span>
            <div>
              <h2 className="font-medium">{title}</h2>
              <p className="mt-1 max-w-[56ch] text-sm/6 text-muted-foreground">
                {text}
              </p>
            </div>
          </li>
        ))}
      </ol>
      <Button size="lg" className="mt-10" asChild>
        <Link to="/workflows/new">Write your first rule</Link>
      </Button>
    </Page>
  )
}
