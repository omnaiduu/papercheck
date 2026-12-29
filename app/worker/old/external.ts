/** POST /workflows/:id/run: other programs send papers with the key of a workflow and wait for the answer. The website sends them here too. */
import type { Context } from "hono"
import { nanoid } from "nanoid"
import type { TestCase } from "../../shared/types"
import { countTry, type App } from "./auth"
import { keyHolder } from "./guests"
import { findWorkflow, getRun, hasEnded, resultOf } from "./db"
import { notLive, Refusal } from "./errors"
import type { Counted } from "./limits"
import { uploadOf } from "./papers"
import { runnerOf, type Refused, type RunRunner } from "./run"

const WAIT_MS = 90_000

export async function runFromOutside(c: Context<App>) {
  const { env } = c
  const workflow = await findWorkflow(env, c.req.param("id") ?? "")
  const holder = workflow && (await keyHolder(c, workflow))
  if (!workflow || !holder)
    throw new Refusal(
      401,
      "wrong_key",
      "The key of this workflow is missing or not right."
    )
  if (workflow.status !== "live") throw notLive()
  if (holder.by) await countTry(c, "run")
  const dedupeKey = idempotencyKey(c)

  const runId = await takeUpload(c, {
    workflowId: workflow.id,
    source: "api",
    by: holder.by,
    dedupeKey,
  })
  // When the object restarts while we wait, the caller gets the 202 and asks again later
  await runnerOf(runId)
    .ended(runId, WAIT_MS)
    .catch(() => {})
  const run = await getRun(env, runId)
  if (!hasEnded(run.status))
    return c.json(
      {
        runId,
        status: run.status,
        url: `${new URL(c.req.url).origin}/api/runs/${runId}`,
      },
      202
    )
  const { evaluation, readings } = resultOf(run)
  return c.json({
    runId,
    status: run.status,
    verdict: run.verdict,
    reason: run.reason ?? run.error,
    findings: evaluation?.findings ?? [],
    readings,
  })
}

/** Hashing files and decoding base64 take more CPU time than a request has, so the Durable Object reads the body. */
export async function takeUpload(
  c: Context<App>,
  o: Omit<Parameters<RunRunner["takeRequest"]>[1], "id">
): Promise<string> {
  const id = nanoid()
  const taken = await runnerOf(id).takeRequest(uploadOf(c), { id, ...o })
  if ("runId" in taken) return taken.runId
  throw refusalOf(taken)
}
/** The same for papers that are kept as a test. */
export async function takeTest(
  c: Context<App>,
  workflowId: string,
  by: Counted | null
): Promise<TestCase> {
  const taken = await runnerOf(nanoid()).takeTest(uploadOf(c), workflowId, by)
  if ("test" in taken) return taken.test
  throw refusalOf(taken)
}
const refusalOf = ({ refused: { status, code, message } }: Refused) =>
  new Refusal(status, code, message)

export function idempotencyKey(c: Context<App>): string | null {
  const key = c.req.header("Idempotency-Key")?.trim() || null
  if (key && key.length > 200)
    throw new Refusal(
      400,
      "bad_request",
      "The Idempotency-Key may have at most 200 characters."
    )
  return key
}
