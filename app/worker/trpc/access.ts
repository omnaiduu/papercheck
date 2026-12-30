/** Which workflow, run or test this person may see or change. Every call that names one goes through here. */
import type { Context } from "hono"
import type { App } from "../auth"
import {
  getTest,
  getWorkflow,
  mayEdit,
  runAccess,
  testRows,
  visibleWorkflow,
  workflowFor,
  type StoredWorkflow,
  type TestRow,
} from "../db"
import { notFound, Refusal } from "../errors"
import { guestToken, notYours } from "../guests"

type C = Context<App>

export const visible = (c: C, id: string) =>
  visibleWorkflow(c.env, c.get("viewer"), id)
/** The workflow, for its maker or the owner. Others learn that it exists only when they can see it anyway. */
export async function editable(c: C, id: string): Promise<StoredWorkflow> {
  const found = await visible(c, id)
  if (!mayEdit(c.get("viewer"), found.guest)) throw notYours()
  return found
}
/** For the rule helper, what another visitor made does not exist. The owner's public workflows stay visible. */
export async function ownOrPublic(c: C, id: string): Promise<StoredWorkflow> {
  const found = await visible(c, id)
  if (found.guest && !mayEdit(c.get("viewer"), found.guest))
    throw notFound("workflow")
  return found
}
export async function editableRun(c: C, id: string): Promise<string> {
  const viewer = c.get("viewer")
  const access = await runAccess(c.env, viewer, id)
  if (!access?.shown) throw notFound("run")
  if (!mayEdit(viewer, access.guest)) throw notYours()
  return id
}
export async function editableTest(c: C, id: string): Promise<TestRow> {
  const viewer = c.get("viewer")
  const test = await getTest(c.env, id)
  const { guest } = await getWorkflow(c.env, test.workflow_id)
  if (mayEdit(viewer, guest)) return test
  const seen = await testRows(c.env, viewer, test.workflow_id)
  throw seen.some((t) => t.id === id) ? notYours() : notFound("test")
}
export const notInDemo = (message: string) =>
  new Refusal(403, "not_in_demo", message)
/** A workflow as this person sees it. */
export async function workflow(c: C, id: string) {
  const viewer = c.get("viewer")
  const found = await visible(c, id)
  const token = viewer.guest && (await guestToken(c.env, id, viewer.guest))
  return workflowFor(c.env, viewer, found, token)
}
