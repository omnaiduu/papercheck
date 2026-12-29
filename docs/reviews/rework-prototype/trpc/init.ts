import { initTRPC, TRPCError, type TRPC_ERROR_CODE_KEY } from "@trpc/server"
import type { Context } from "hono"
import { ZodError } from "zod"
import type { App, Viewer } from "../auth"
import { asRefusal, Refusal } from "../errors"

export type Ctx = { c: Context<App>; env: Env; viewer: Viewer }
const CODE: Partial<Record<number, TRPC_ERROR_CODE_KEY>> = { 400: "BAD_REQUEST", 401: "UNAUTHORIZED", 403: "FORBIDDEN", 404: "NOT_FOUND", 409: "CONFLICT", 413: "PAYLOAD_TOO_LARGE", 415: "UNSUPPORTED_MEDIA_TYPE", 422: "UNPROCESSABLE_CONTENT", 502: "BAD_GATEWAY", 429: "TOO_MANY_REQUESTS" }
const t = initTRPC.context<Ctx>().create({
  errorFormatter({ shape, error }) {
    const refusal = asRefusal(error.cause)
    const first = error.cause instanceof ZodError ? error.cause.issues[0] : undefined
    const known = refusal ? { code: refusal.code, message: refusal.message } : first ? { code: "bad_request", message: `${first.path.length ? `"${first.path.join(".")}": ` : ""}${first.message}.` }
      : { code: "server_error", message: "Something went wrong on the server. Try again." }
    return { ...shape, message: known.message, data: { httpStatus: shape.data.httpStatus, code: shape.data.code, refusal: known.code } }
  },
})
/** Our own refusals keep their status and code. */
const refusals = t.middleware(async ({ next }) => {
  const r = await next()
  if (r.ok) return r
  const refusal = asRefusal(r.error.cause)
  if (refusal) throw new TRPCError({ code: CODE[refusal.status] ?? "INTERNAL_SERVER_ERROR", message: refusal.message, cause: r.error.cause })
  return r
})
export const router = t.router
export const anyone = t.procedure.use(refusals)
export const ownerOnly = anyone.use(({ ctx, next }) => {
  if (!ctx.viewer.owner) throw new Refusal(401, "owner_only", "Only the owner can do this. Sign in first.")
  return next()
})
