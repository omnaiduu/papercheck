import { useSuspenseQuery } from "@tanstack/react-query"
import { createFileRoute } from "@tanstack/react-router"
import { CheckCheckIcon } from "lucide-react"
import { useOwner } from "@/components/owner"
import { Nothing, OwnerOnly, Page, PageHeader } from "@/components/page"
import { RunList } from "@/components/run-list"
import { waitingQuery } from "@/lib/queries"

export const Route = createFileRoute("/review")({
  loader: async ({ context }) => {
    // oxlint-disable-next-line typescript/no-deprecated -- the new call would keep the data "static"
    await context.queryClient.ensureQueryData(waitingQuery)
    return { crumbs: [{ label: "Needs review", to: "/review" }] }
  },
  head: () => ({ meta: [{ title: "Needs review · Papercheck" }] }),
  component: Review,
})

function Review() {
  const { owner } = useOwner()
  const { data: runs } = useSuspenseQuery(waitingQuery)
  return (
    <Page>
      <PageHeader
        title="Needs review"
        description="Live papers where the app was not sure, or had to stop. Open one, look at the paper, and set the answer."
      />
      <div className="mt-8">
        {!owner ? (
          <OwnerOnly />
        ) : runs.length > 0 ? (
          <RunList runs={runs} showWorkflow />
        ) : (
          <Nothing
            icon={CheckCheckIcon}
            title="Nothing is waiting"
            text="When the app is not sure about a paper, it waits here for you."
          />
        )}
      </div>
    </Page>
  )
}
