import { useSuspenseQuery } from "@tanstack/react-query"
import { Link, createFileRoute } from "@tanstack/react-router"
import { ArrowRightIcon, PlusIcon } from "lucide-react"
import type { WorkflowSummary } from "@shared/types"
import { Page, PageHeader } from "@/components/page"
import { Button } from "@/components/ui/button"
import { StatusLabel, VerdictBar, parts } from "@/components/verdict"
import { plural } from "@/lib/format"
import { workflowsQuery } from "@/lib/queries"

export const Route = createFileRoute("/")({
  loader: async ({ context }) => {
    await context.queryClient.ensureQueryData(workflowsQuery)
    return { crumbs: [{ label: "Workflows", to: "/" }] }
  },
  component: Workflows,
})

function Workflows() {
  const { data: workflows } = useSuspenseQuery(workflowsQuery)
  if (workflows.length === 0) return <FirstWorkflow />
  return (
    <Page>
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
      <ul className="mt-8 grid gap-3">
        {workflows.map((w) => (
          <li key={w.id}>
            <WorkflowRow workflow={w} />
          </li>
        ))}
      </ul>
    </Page>
  )
}

function WorkflowRow({ workflow: w }: { workflow: WorkflowSummary }) {
  return (
    <Link
      to="/workflows/$id"
      params={{ id: w.id }}
      className="group grid gap-4 rounded-xl border bg-card p-4 transition-colors outline-none hover:border-foreground/20 focus-visible:ring-2 focus-visible:ring-ring sm:p-5 md:grid-cols-[1fr_23rem] md:gap-10"
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className="font-medium">{w.name}</h2>
          <StatusLabel status={w.status} />
        </div>
        <p className="mt-1.5 line-clamp-2 max-w-[62ch] text-sm/6 text-muted-foreground">
          {w.sentence}
        </p>
      </div>
      <div className="flex flex-col justify-center gap-2.5">
        {w.counts.total === 0 ? (
          <span className="flex items-center gap-1.5 text-sm text-muted-foreground group-hover:text-foreground">
            No papers checked yet
            <ArrowRightIcon
              className="size-3.5 transition-transform group-hover:translate-x-0.5"
              aria-hidden
            />
          </span>
        ) : (
          <>
            <VerdictBar counts={w.counts} />
            <div className="flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-muted-foreground tabular-nums">
              {parts(w.counts)
                .filter((p) => p.key !== "failed" || p.n > 0)
                .map((p) => (
                  <span key={p.key} className="flex items-center gap-1.5">
                    <p.icon className={`size-3.5 ${p.text}`} aria-hidden />
                    {p.label}{" "}
                    <span className="font-medium text-foreground">{p.n}</span>
                  </span>
                ))}
            </div>
            <span className="sr-only">
              {plural(w.counts.total, "live run")}
            </span>
          </>
        )}
      </div>
    </Link>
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
      <h1 className="text-3xl font-semibold tracking-tight text-balance">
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
