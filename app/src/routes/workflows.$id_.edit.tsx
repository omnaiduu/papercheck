import { useSuspenseQuery } from "@tanstack/react-query"
import { createFileRoute } from "@tanstack/react-router"
import { Builder } from "@/components/builder"
import { workflowQuery } from "@/lib/queries"

export const Route = createFileRoute("/workflows/$id_/edit")({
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
  const { data: workflow } = useSuspenseQuery(workflowQuery(id))
  return <Builder key={`${id}-${workflow.version}`} workflow={workflow} />
}
