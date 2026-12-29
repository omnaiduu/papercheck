import { useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { useAction } from "@/hooks/use-action"
import { api } from "@/lib/api"
import { refreshResults, unfinished } from "@/lib/queries"
import { loadSample, type Sample } from "@/lib/samples"

declare module "@tanstack/react-router" {
  interface HistoryState {
    /** The server gave an earlier result of the same sample again. */
    seenBefore?: boolean
  }
}

/** Sends a sample to its workflow, always as a test, and opens the result. */
export function useStartSample(workflowId: string) {
  const client = useQueryClient()
  const navigate = useNavigate()
  return useAction({
    mutationFn: async (sample: Sample) =>
      api.startRun(
        workflowId,
        await loadSample(sample),
        "test",
        sample.expected,
        crypto.randomUUID()
      ),
    onSuccess: (run) => {
      void refreshResults(client, workflowId)
      return navigate({
        to: "/runs/$id",
        params: { id: run.id },
        // A new one cannot have ended yet
        state: { seenBefore: !unfinished(run) },
      })
    },
  })
}
