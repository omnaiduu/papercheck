import { useSuspenseQuery } from "@tanstack/react-query"
import { createFileRoute } from "@tanstack/react-router"
import { CheckCheckIcon } from "lucide-react"
import { Page, PageHeader, Panel } from "@/components/page"
import { RunList } from "@/components/run-list"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { waitingQuery } from "@/lib/queries"

export const Route = createFileRoute("/review")({
  loader: async ({ context }) => {
    await context.queryClient.ensureQueryData(waitingQuery)
    return { crumbs: [{ label: "Needs review", to: "/review" }] }
  },
  head: () => ({ meta: [{ title: "Needs review · Papercheck" }] }),
  component: Review,
})

function Review() {
  const { data: runs } = useSuspenseQuery(waitingQuery)
  return (
    <Page>
      <PageHeader
        title="Needs review"
        description="Live papers where the app was not sure, or had to stop. Open one, look at the paper, and set the answer."
      />
      <div className="mt-8">
        {runs.length > 0 ? (
          <RunList runs={runs} showWorkflow />
        ) : (
          <Panel>
            <Empty className="py-16">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <CheckCheckIcon />
                </EmptyMedia>
                <EmptyTitle>Nothing is waiting</EmptyTitle>
                <EmptyDescription>
                  When the app is not sure about a paper, it waits here for you.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          </Panel>
        )}
      </div>
    </Page>
  )
}
