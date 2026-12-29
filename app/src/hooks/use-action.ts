import { useCallback, useRef } from "react"
import { useMutation, type UseMutationOptions } from "@tanstack/react-query"
import { useOwner } from "@/components/owner"

/**
 * For everything that creates, changes or sends something. `run` does nothing while an earlier call
 * is still going, even for two clicks in the same tick, before a button can show as disabled.
 * Failures are shown to the person unless onError says otherwise.
 */
export function useAction<Out, In = void>(
  options: UseMutationOptions<Out, Error, In>
) {
  const { report } = useOwner()
  const { mutateAsync, isPending, isError } = useMutation({
    onError: report,
    ...options,
  })
  const busy = useRef(false)
  const run = useCallback(
    async (input: In) => {
      if (busy.current) return
      busy.current = true
      try {
        await mutateAsync(input)
      } catch {
        // onError has shown it.
      } finally {
        busy.current = false
      }
    },
    [mutateAsync]
  )
  return { run, isPending, isError }
}
