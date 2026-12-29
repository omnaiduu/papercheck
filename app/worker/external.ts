/** POST /workflows/:id/run: other programs send papers with the key of a workflow and wait for the answer. */
import type { Context } from "hono"
import { nanoid } from "nanoid"
import { sameText, sha256, type App } from "./auth"
import { findWorkflow, getRun, hasEnded, resultOf } from "./db"
import { Refusal } from "./errors"
import { createRun } from "./intake"
import { papersOf } from "./papers"
import { runnerOf, type Taken } from "./run"

const WAIT_MS = 90_000

export async function runFromOutside(c: Context<App>) {
  const { env } = c
  const workflow = await findWorkflow(env, c.req.param("id") ?? "")
  const key = /^Bearer (\S{1,200})$/i.exec(
    c.req.header("Authorization") ?? ""
  )?.[1]
  if (
    !workflow?.api_key_hash ||
    !key ||
    !(await sameText(await sha256(key), workflow.api_key_hash))
  )
    throw new Refusal(
      401,
      "wrong_key",
      "The key of this workflow is missing or not right."
    )
  if (workflow.status !== "live")
    throw new Refusal(409, "not_live", "This workflow is not live.")
  const dedupeKey = c.req.header("Idempotency-Key")?.trim() || null
  if (dedupeKey && dedupeKey.length > 200)
    throw new Refusal(
      400,
      "bad_request",
      "The Idempotency-Key may have at most 200 characters."
    )

  const id = nanoid()
  let taken: Taken
  if (/^multipart\/form-data/i.test(c.req.header("Content-Type") ?? "")) {
    const papers = papersOf(await readForm(c))
    const runId = await createRun(env, papers, {
      id,
      workflow,
      mode: "live",
      source: "api",
      dedupeKey,
    })
    if (runId === id) await runnerOf(id).start(id)
    taken = { runId }
  } else {
    // Decoding base64 takes more CPU time than this request has, so the Durable Object reads the body
    const body = c.req.raw.body ?? new Blob([]).stream()
    taken = await runnerOf(id).takeJson(body, {
      id,
      workflowId: workflow.id,
      dedupeKey,
    })
  }
  if ("refused" in taken) {
    const { status, code, message } = taken.refused
    throw new Refusal(status, code, message)
  }

  const { runId } = taken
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

const MAX_FORM = 60 * 1024 * 1024
export async function readForm(c: Context<App>): Promise<FormData> {
  // A form is held in memory, and a Worker has 128 MB
  if (Number(c.req.header("Content-Length") ?? 0) > MAX_FORM)
    throw new Refusal(
      413,
      "too_large",
      "These files are too large together. Send at most 60 MB at once."
    )
  return c.req.formData().catch(() => {
    throw new Refusal(
      400,
      "bad_request",
      "Send the papers as multipart form data."
    )
  })
}
