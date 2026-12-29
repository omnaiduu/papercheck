/** What a rule must meet before it is saved, beyond its shape. */
import type { Action, WorkflowDefinition } from "../../shared/types"
import { validateDefinition } from "../../shared/validate"
import { checkWebhookAddress } from "../actions"
import { workflowNames } from "../db"
import { invalid, Refusal } from "../errors"
import { GUEST_RULE_CHARS } from "../limits"
import { notInDemo } from "./access"

const MAX_ACTIONS = 10
/** Starting a workflow needs more queries than sending a message. */
const MAX_NEXT = 3

export async function checkRule(
  env: Env,
  definition: unknown,
  /** The workflow that is changed, or who makes a new one. */
  { id, guest }: { id?: string; guest: string | null }
): Promise<WorkflowDefinition> {
  if (guest && JSON.stringify(definition ?? null).length > GUEST_RULE_CHARS)
    throw new Refusal(413, "too_large", "This rule is too long for the demo.")
  const checked = validateDefinition(definition)
  if (!checked.ok) throw invalid(checked.errors.join(" "))
  for (const a of checked.definition.actions) {
    if (guest && a.type !== "workflow")
      throw notInDemo("This demo cannot send emails or call webhooks.")
    const refused = a.type === "webhook" && checkWebhookAddress(a.target)
    if (refused) throw invalid(refused)
  }
  // Each needs up to three queries, and the free plan allows 50 in one go
  if (checked.definition.actions.length > MAX_ACTIONS)
    throw invalid(`One workflow can send at most ${MAX_ACTIONS} messages.`)
  const actions = await withNames(env, checked.definition.actions, guest, id)
  return { ...checked.definition, actions }
}
/** Checks which workflows come next, and keeps their names: visitors must not read them in the rule. */
async function withNames(
  env: Env,
  actions: Action[],
  guest: string | null,
  self?: string
) {
  const targets = actions.flatMap((a) =>
    a.type === "workflow" ? [a.target] : []
  )
  if (!targets.length) return actions
  if (self && targets.includes(self))
    throw invalid("A workflow cannot start itself.")
  if (new Set(targets).size < targets.length)
    throw invalid("Two actions start the same workflow twice. Use one action.")
  if (targets.length > MAX_NEXT)
    throw invalid(`One workflow can start at most ${MAX_NEXT} others.`)
  const names = new Map(
    (await workflowNames(env, guest)).map((w) => [w.id, w.name] as const)
  )
  if (!targets.every((id) => names.has(id)))
    throw invalid(
      "An action starts a workflow that does not exist any more. Remove that action."
    )
  return actions.map((a) =>
    a.type === "workflow" ? { ...a, name: names.get(a.target) } : a
  )
}
