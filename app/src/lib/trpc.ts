import {
  TRPCClientError,
  createTRPCClient,
  httpLink,
  routerType,
} from "@trpc/client"
// Types only: no code of the server gets into the website
import type { AppRouter } from "../../worker/trpc/router"

/**
 * An answer from the server that is not a success. The message is written for people.
 * tRPC passes on errors of its own class unchanged, so the pages see this one kind for every request.
 */
export class ApiFailure extends TRPCClientError<AppRouter> {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    // The parent sets its own prototype, and then `instanceof ApiFailure` would be false
    Object.setPrototypeOf(this, ApiFailure.prototype)
    this.name = "ApiFailure"
    this.status = status
    this.code = code
  }
}

/** Addresses outside tRPC, and refusals before it, say `code` in words. tRPC has a number there and the words in `data`. */
type Refused = {
  error?: { message?: string; code?: unknown; data?: { code?: string } }
}
/** A request with what every request of the website says. A refusal, or no answer, becomes an `ApiFailure`. */
export async function send(
  address: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  let response: Response
  const headers = new Headers(init?.headers)
  // A rule may use "today", and a visitor's today is the day where their browser is
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions()
  if (timeZone) headers.set("X-Time-Zone", timeZone)
  try {
    response = await fetch(address, { ...init, headers })
  } catch (error) {
    if (init?.signal?.aborted) throw error
    throw new ApiFailure(
      0,
      "offline",
      "We could not reach the server. Check your connection and try again."
    )
  }
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null)
    const known = (body as Refused | null)?.error
    const code = known?.data?.code ?? known?.code
    throw new ApiFailure(
      response.status,
      typeof code === "string" ? code : "unknown",
      known?.message ?? "Something went wrong on the server. Try again."
    )
  }
  return response
}
/** The JSON of a good answer. */
export async function ask(
  address: RequestInfo | URL,
  init?: RequestInit
): Promise<unknown> {
  const response = await send(address, init)
  const body: unknown = await response.json().catch(() => null)
  if (body === null)
    throw new ApiFailure(
      response.status,
      "bad_answer",
      "The server sent an answer we could not read. Try again."
    )
  return body
}

export const client = createTRPCClient({
  router: routerType<AppRouter>(),
  links: [
    // Not the batch link: the server takes one call in a request (docs/CONTRACT.md)
    httpLink({
      url: new URL("/api/trpc", window.location.origin),
      fetch: async (address, init) => {
        const body = await ask(address, init as RequestInit)
        return { ok: true, json: async () => body }
      },
    }),
  ],
})
