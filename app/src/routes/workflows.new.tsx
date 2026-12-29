import { createFileRoute } from "@tanstack/react-router"
import { Builder } from "@/components/builder"

export const Route = createFileRoute("/workflows/new")({
  loader: () => ({
    crumbs: [
      { label: "Workflows", to: "/" },
      { label: "New workflow", to: "/workflows/new" },
    ],
  }),
  head: () => ({ meta: [{ title: "New workflow · Papercheck" }] }),
  component: () => <Builder key="new" />,
})
