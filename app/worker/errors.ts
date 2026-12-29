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
export const invalid = (message: string) => new Refusal(422, "invalid", message)

/** What an error may say to the outside. Null means: say nothing about it and log it. */
export function asRefusal(error: unknown): Refusal | null {
  if (error instanceof Refusal) return error
  if (error instanceof ModelError)
    return error.code === "daily_limit"
      ? new Refusal(429, "daily_limit", error.message)
      : new Refusal(502, "model_failed", error.message)
  return null
}
