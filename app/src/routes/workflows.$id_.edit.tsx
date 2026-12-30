import { useSuspenseQuery } from "@tanstack/react-query"
import { createFileRoute } from "@tanstack/react-router"
import { Builder } from "@/components/builder"
import { workflowQuery } from "@/lib/queries"

export const Route = createFileRoute("/workflows/$id_/edit")({
  // Set after "Try with sample receipts", to say that they are samples
  validateSearch: (search): { samples?: boolean } =>
    search.samples ? { samples: true } : {},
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
        { label: "Edit rule", to: `/workflows/${id}/edit` },
      ],
    }
  },
  head: ({ loaderData }) => ({
    meta: [{ title: `Edit rule · ${loaderData?.name} · Papercheck` }],
  }),
  component: Edit,
})
function Edit() {
  const { id } = Route.useParams()
  const { samples } = Route.useSearch()
  const { data: workflow } = useSuspenseQuery(workflowQuery(id))
  // A draft is saved quietly while example papers are used, and that must not start the page again
  const key =
    workflow.status === "draft" ? id : `${id}-${workflow.version.toString()}`
  return <Builder key={key} workflow={workflow} samples={samples} />
}
