/** The calls of the website. Everything here is typed for both sides, so a mismatch does not compile. */
import { initTRPC, type TRPCError } from "@trpc/server"
import type { Context } from "hono"
import { z } from "zod"
import type { App } from "../auth"
import { asRefusal, Refusal } from "../errors"

/** Who asks is in `c.get("viewer")`. It is not copied here, because `writer(c)` can change it. */
export type Ctx = { c: Context<App> }

const t = initTRPC.context<Ctx>().create({
  // The status of the answer is `httpStatus`. Nothing of the default data is kept: it can hold a stack trace
  errorFormatter({ shape, error }) {
    const { status, code, message } = refusalOf(error)
    return { code: shape.code, message, data: { httpStatus: status, code } }
  },
})

const SERVER_ERROR = {
  status: 500,
  code: "server_error",
  message: "Something went wrong on the server. Try again.",
}
/** Our own refusals keep status, code and words. The others are errors of tRPC, about the request itself. */
function refusalOf(error: TRPCError): {
  status: number
  code: string
  message: string
} {
  const { cause } = error
  const refusal = asRefusal(cause)
  if (refusal) return refusal
  if (error.code === "BAD_REQUEST" && cause instanceof z.ZodError) {
    const { path, message } = cause.issues[0]
    return {
      status: 422,
      code: "invalid",
      message: `${path.length ? `"${path.join(".")}": ` : ""}${message}.`,
    }
  }
  switch (error.code) {
    case "NOT_FOUND":
      return {
        status: 404,
        code: "not_found",
        message: "This address does not exist.",
      }
    case "PARSE_ERROR":
    case "BAD_REQUEST":
      return {
        status: 400,
        code: "bad_request",
        message:
          cause instanceof SyntaxError
            ? "This request is not valid JSON."
            : "We could not read this request.",
      }
    case "METHOD_NOT_SUPPORTED":
      return {
        status: 405,
        code: "wrong_method",
        message: "This address takes another kind of request.",
      }
    case "UNSUPPORTED_MEDIA_TYPE":
      return {
        status: 415,
        code: "wrong_type",
        message: "This request is not sent as JSON.",
      }
    default:
      return SERVER_ERROR
  }
}

export const router = t.router
export const anyone = t.procedure
export const ownerOnly = anyone.use(({ ctx, next }) => {
  if (!ctx.c.get("viewer").owner)
    throw new Refusal(
      401,
      "owner_only",
      "Only the owner can do this. Sign in first."
    )
  return next()
})
export const Id = z.object({ id: z.string().max(100) })
export const InWorkflow = z.object({ workflowId: z.string().max(100) })
