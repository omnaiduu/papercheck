import { useSuspenseQuery } from "@tanstack/react-query"
import { Link, Outlet, createFileRoute, useMatch } from "@tanstack/react-router"
import { FileUpIcon, PencilIcon } from "lucide-react"
import { useOwner } from "@/components/owner"
import { Page, PageHeader } from "@/components/page"
import { Button } from "@/components/ui/button"
import { StatusLabel } from "@/components/verdict"
import { useChangeStatus } from "@/hooks/use-change-status"
import { workflowQuery } from "@/lib/queries"
import { canTry } from "@/lib/samples"

export const Route = createFileRoute("/workflows/$id")({
  loader: async ({ context, params: { id } }) => {
    const { definition } = await context.queryClient.ensureQueryData(
      workflowQuery(id)
    )
    return {
      name: definition.name,
      crumbs: [
        { label: "Workflows", to: "/" },
        { label: definition.name, to: `/workflows/${id}` },
      ],
    }
  },
  head: ({ loaderData }) => ({
    meta: [{ title: `${loaderData?.name ?? "Workflow"} · Papercheck` }],
  }),
  component: WorkflowLayout,
})

const tabs = [
  { to: "/workflows/$id", label: "Overview" },
  { to: "/workflows/$id/runs", label: "Runs" },
  { to: "/workflows/$id/tests", label: "Tests" },
] as const
const ownerTabs = [
  ...tabs,
  { to: "/workflows/$id/settings", label: "Settings" },
] as const

function WorkflowLayout() {
  const { id } = Route.useParams()
  const { data: workflow } = useSuspenseQuery(workflowQuery(id))
  const { owner } = useOwner()
  // The overview shows the sample papers to visitors, so it needs no button to them.
  const atOverview = useMatch({
    from: "/workflows/$id/",
    shouldThrow: false,
  })
  const change = useChangeStatus(id)
  return (
    <Page>
      <PageHeader
        above={
          owner && <StatusLabel status={workflow.status} className="mb-1.5" />
        }
        title={workflow.definition.name}
        description={workflow.definition.sentence}
        actions={
          owner ? (
            <>
              <Button variant="outline" size="lg" asChild>
                <Link to="/workflows/$id/edit" params={{ id }}>
                  <PencilIcon data-icon="inline-start" />
                  Edit rule
                </Link>
              </Button>
              <Button size="lg" asChild>
                <Link to="/workflows/$id/check" params={{ id }}>
                  <FileUpIcon data-icon="inline-start" />
                  Check papers
                </Link>
              </Button>
            </>
          ) : (
            !atOverview &&
            canTry(workflow, owner) && (
              <Button size="lg" asChild>
                <Link to="/workflows/$id/check" params={{ id }}>
                  Try a sample paper
                </Link>
              </Button>
            )
          )
        }
      />
      {owner && workflow.status !== "live" && (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 text-sm">
          <p>
            {workflow.status === "draft"
              ? "This is a draft. Try some papers as a test, then turn it on."
              : "Paused. Papers sent by email or API are not accepted."}
          </p>
          <Button
            size="sm"
            variant="secondary"
            disabled={change.isPending}
            onClick={() => void change.run({ status: "live" })}
          >
            Turn on
          </Button>
        </div>
      )}
      <nav
        aria-label="Workflow"
        className="mt-7 flex gap-6 overflow-x-auto border-b text-sm"
      >
        {(owner ? ownerTabs : tabs).map((tab) => (
          <Link
            key={tab.to}
            to={tab.to}
            params={{ id }}
            activeOptions={{ exact: true, includeSearch: false }}
            className="border-b-2 border-transparent pb-2.5 font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:text-foreground focus-visible:underline focus-visible:underline-offset-4 data-[status=active]:border-primary data-[status=active]:text-foreground"
          >
            {tab.label}
          </Link>
        ))}
      </nav>
      <div className="pt-7">
        <Outlet />
      </div>
    </Page>
  )
}
