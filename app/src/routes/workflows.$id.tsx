import { useSuspenseQuery } from "@tanstack/react-query"
import {
  Link,
  Outlet,
  createFileRoute,
  useMatchRoute,
} from "@tanstack/react-router"
import { FileUpIcon, PencilIcon } from "lucide-react"
import { Page, PageHeader } from "@/components/page"
import { Button } from "@/components/ui/button"
import { useEmailWatch } from "@/components/send-ways"
import { StatusLabel } from "@/components/verdict"
import { useChangeStatus } from "@/hooks/use-change-status"
import { workflowQuery } from "@/lib/queries"
import { canUse } from "@/lib/samples"

export const Route = createFileRoute("/workflows/$id")({
  loader: async ({ context, params: { id } }) => {
    // oxlint-disable-next-line typescript/no-deprecated -- the new call would keep the data "static"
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
  { to: "/workflows/$id/check", label: "Send papers" },
  { to: "/workflows/$id/runs", label: "Results" },
  { to: "/workflows/$id/tests", label: "Tests" },
] as const
const makerTabs = [
  ...tabs,
  { to: "/workflows/$id/settings", label: "Settings" },
] as const

function WorkflowLayout() {
  const { id } = Route.useParams()
  const { data: workflow } = useSuspenseQuery(workflowQuery(id))
  const { canEdit } = workflow
  useEmailWatch(workflow)
  const change = useChangeStatus(id)
  const sending = useMatchRoute()({
    to: "/workflows/$id/check",
    params: { id },
  })
  return (
    <Page>
      <PageHeader
        above={
          <span className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground empty:hidden">
            {(canEdit || workflow.status !== "live") && (
              <StatusLabel status={workflow.status} />
            )}
            {workflow.madeBy === "visitor" &&
              "Made by a visitor. Deleted 24 hours after it was made."}
          </span>
        }
        title={workflow.definition.name}
        description={workflow.definition.sentence}
        actions={
          <>
            {canEdit && (
              <Button variant="outline" size="lg" asChild>
                <Link to="/workflows/$id/edit" params={{ id }}>
                  <PencilIcon data-icon="inline-start" />
                  Edit rule
                </Link>
              </Button>
            )}
            {canUse(workflow) && !sending && (
              <Button size="lg" asChild>
                <Link to="/workflows/$id/check" params={{ id }}>
                  <FileUpIcon data-icon="inline-start" />
                  Send papers
                </Link>
              </Button>
            )}
          </>
        }
      />
      {canEdit && workflow.status !== "live" && (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 text-sm">
          <p>
            {workflow.status === "draft"
              ? "This is a draft. Try some papers as a test, then turn it on."
              : "Paused. New papers are not accepted, except as a test."}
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
        className="mt-7 flex gap-4 overflow-x-auto border-b text-sm whitespace-nowrap sm:gap-6"
      >
        {(canEdit ? makerTabs : tabs).map((tab) => (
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
