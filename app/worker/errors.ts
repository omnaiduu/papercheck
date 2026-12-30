import type { z } from "zod"
import { ModelError } from "./model"

export type RefusalStatus =
  400 | 401 | 403 | 404 | 409 | 413 | 415 | 422 | 429 | 502
/** A request we do not accept. The message is plain and is shown to people. */
export class Refusal extends Error {
  readonly status: RefusalStatus
  readonly code: string
  constructor(status: RefusalStatus, code: string, message: string) {
    super(message)
    this.name = "Refusal"
    this.status = status
    this.code = code
  }
}

export const notFound = (what: string) =>
  new Refusal(404, "not_found", `This ${what} does not exist.`)
export const notLive = () =>
  new Refusal(
    409,
    "not_live",
    "This workflow is not live, so it takes only test runs of the owner."
  )
export const invalid = (message: string) => new Refusal(422, "invalid", message)
/** The first thing wrong with what was sent, with where it is. */
export function badInput(error: z.ZodError) {
  const { path, message } = error.issues[0]
  return invalid(`${path.length ? `"${path.join(".")}": ` : ""}${message}.`)
}

export const VERDICTS = ["pass", "problem", "not_sure"] as const
export function choice<const T extends string>(
  value: unknown,
  allowed: readonly T[],
  name: string
): T {
  const found = allowed.find((a) => a === value)
  if (!found) throw invalid(`"${name}" must be one of: ${allowed.join(", ")}.`)
  return found
}

/** What an error may say to the outside. Null means: say nothing about it and log it. */
export function asRefusal(error: unknown): Refusal | null {
  if (error instanceof Refusal) return error
  if (error instanceof ModelError)
    return error.code === "daily_limit"
      ? new Refusal(429, "daily_limit", error.message)
      : new Refusal(502, "model_failed", error.message)
  return null
}
