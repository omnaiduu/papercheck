import { useQuery } from "@tanstack/react-query"
import type { Action, Delivery } from "@shared/types"
import { workflowsQuery } from "@/lib/queries"

type Target = Pick<Action | Delivery, "type" | "target"> & { name?: string }

/** Where an action leads, in words. For a workflow the target is an id, which says nothing to people. */
export function useTargetName() {
  const { data } = useQuery(workflowsQuery)
  return ({ type, target, name }: Target) => {
    // The server hides where the actions of somebody else lead
    if (type !== "workflow" || !/^[\w-]+$/.test(target)) return target
    if (!data) return name ?? "another workflow"
    return (
      data.find((w) => w.id === target)?.name ?? "a workflow that was deleted"
    )
  }
}
