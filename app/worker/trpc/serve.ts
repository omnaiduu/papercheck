import { fetchRequestHandler } from "@trpc/server/adapters/fetch"
import type { Context } from "hono"
import type { App } from "../auth"
import { asRefusal } from "../errors"
import { appRouter } from "./router"

export const TRPC = "/api/trpc"

/** Answers the calls of the website. */
export async function serveTrpc(c: Context<App>): Promise<Response> {
  const answer = await fetchRequestHandler({
    endpoint: TRPC,
    req: c.req.raw,
    router: appRouter,
    // One request, one call: two first writes of a guest in one request would make two guests of one person
    allowBatching: false,
    createContext: () => ({ c }),
    onError: ({ error, path }) => {
      if (error.code === "INTERNAL_SERVER_ERROR" && !asRefusal(error.cause))
        console.error(c.req.method, path, error.cause ?? error)
    },
  })
  // Not `return answer`: that loses the cookies that were set on `c`
  return c.newResponse(answer.body, answer)
}
