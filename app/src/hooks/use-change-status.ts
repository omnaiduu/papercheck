import { useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { useAction } from "@/hooks/use-action"
import { api } from "@/lib/api"
import { workflowQuery, workflowsQuery } from "@/lib/queries"

/** Turns a workflow on or off, or shows it to visitors. */
export function useChangeStatus(id: string) {
  const client = useQueryClient()
  return useAction({
    mutationFn: (change: Parameters<typeof api.setStatus>[1]) =>
      api.setStatus(id, change),
    onSuccess: (saved, change) => {
      client.setQueryData(workflowQuery(id).queryKey, saved)
      void client.invalidateQueries({ queryKey: workflowsQuery.queryKey })
      toast.success(
        change.public !== undefined
          ? saved.public
            ? "Public. Visitors can see it."
            : "Private. Only you can see it."
          : saved.status === "live"
            ? "Live. Papers are now checked."
            : "Paused. New papers are not accepted."
      )
    },
  })
}
