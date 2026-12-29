import { z } from "zod"
import { applyCorrections } from "../../shared/engine"
import {
  deliveryFor,
  getRun,
  hasEnded,
  listRuns,
  mayEdit,
  now,
  resultOf,
  runAccess,
  runDetail,
} from "../db"
import { invalid, notFound, Refusal, VERDICTS } from "../errors"
import { explainRun } from "../explain-run"
import { failureKind } from "../failure"
import { writer } from "../guests"
import { modelOf } from "../limits"
import { runnerOf } from "../run"
import { isLate, startRuns } from "../starter"
import {
  retryDelivery,
  runOfDelivery,
  saveExplanation,
  saveReview,
} from "../writes"
import { editableRun, visible } from "./access"
import { anyone, Id, router } from "./init"

export const runs = router({
  /** Of one workflow, or of all that this person may see. */
  list: anyone
    .input(
      z.object({
        workflowId: z.string().max(100).optional(),
        mode: z.enum(["test", "live"]).optional(),
        verdict: z.enum(VERDICTS).optional(),
        review: z.boolean().optional(),
        /** For the owner: what visitors sent, which is left out otherwise. */
        guests: z.boolean().optional(),
        /** The time of the last run of the page before. */
        cursor: z.string().max(100).optional(),
      })
    )
    .query(async ({ ctx: { c }, input }) => {
      const { workflowId, cursor, ...filter } = input
      const found =
        workflowId === undefined ? undefined : await visible(c, workflowId)
      return listRuns(c.env, c.get("viewer"), {
        ...filter,
        before: cursor,
        workflowId: found?.id,
        guests: filter.guests || (found?.guest ? "all" : false),
      })
    }),
  get: anyone.input(Id).query(async ({ ctx: { c }, input: { id } }) => {
    const viewer = c.get("viewer")
    if (!(await runAccess(c.env, viewer, id))?.shown) throw notFound("run")
    const run = await runDetail(c.env, viewer, id)
    // Somebody is waiting for it, so it does not wait for the timer
    if (isLate(run)) c.executionCtx.waitUntil(startRuns([id]))
    return run
  }),
  explain: anyone.input(Id).mutation(async ({ ctx: { c }, input }) => {
    const id = await editableRun(c, input.id)
    const by = await writer(c)
    const run = await runDetail(c.env, c.get("viewer"), id)
    if (!hasEnded(run.status)) throw stillRunning()
    const explanation = await explainRun(
      modelOf(c.env, by),
      failureKind(run),
      run
    )
    await saveExplanation(c.env, run.id, explanation)
    return explanation
  }),
  review: anyone
    .input(
      Id.extend({
        verdict: z.enum(VERDICTS),
        note: z.string().max(2_000).default(""),
        corrections: z.record(z.string(), z.string().max(1_000)).optional(),
      })
    )
    .mutation(async ({ ctx: { c }, input }) => {
      const id = await editableRun(c, input.id)
      const { verdict, note, corrections = {} } = input
      const run = await getRun(c.env, id)
      if (!hasEnded(run.status)) throw stillRunning()
      const result = resultOf(run)
      if (Object.keys(corrections).length) {
        if (!result.readings)
          throw invalid(
            "Nothing was read in this run, so there is nothing to correct."
          )
        // The first reading of each value stays inside the cell
        result.readings = applyCorrections(
          result.readings,
          corrections,
          run.definition
        )
      }
      await saveReview(c.env, run.id, { verdict, note, at: now() }, result)
      return runDetail(c.env, c.get("viewer"), run.id)
    }),
})
const stillRunning = () =>
  new Refusal(409, "still_running", "This run has not ended yet.")

export const deliveries = router({
  retry: anyone.input(Id).mutation(async ({ ctx: { c }, input: { id } }) => {
    const of = await runOfDelivery(c.env, id)
    if (!of) throw notFound("delivery")
    await editableRun(c, of)
    const delivery = await retryDelivery(c.env, id)
    if (!delivery)
      throw new Refusal(
        409,
        "not_failed",
        "Only a delivery that failed can be sent again."
      )
    await runnerOf(delivery.run_id).sendNow(delivery.run_id)
    const { workflow_guest } = await getRun(c.env, of)
    return deliveryFor(mayEdit(c.get("viewer"), workflow_guest), delivery)
  }),
})
