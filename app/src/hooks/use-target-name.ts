import { useQuery } from "@tanstack/react-query"
import type { Action, Delivery } from "@shared/types"
import { useOwner } from "@/components/owner"
import { workflowsQuery } from "@/lib/queries"

type Target = Pick<Action | Delivery, "type" | "target"> & { name?: string }

/** Where an action leads, in words. For a workflow the target is an id, which says nothing to people. */
export function useTargetName() {
  const { owner } = useOwner()
  const { data } = useQuery({ ...workflowsQuery, enabled: owner })
  return ({ type, target, name }: Target) => {
    if (type !== "workflow" || !owner) return target
    if (!data) return name ?? "another workflow"
    return (
      data.find((w) => w.id === target)?.name ?? "a workflow that was deleted"
    )
  }
}
