/** Stands in for the tRPC server. The types come from its router: a call that is missing or answers wrongly does not compile. */
import type {
  AnyTRPCProcedure,
  inferProcedureInput,
  inferProcedureOutput,
} from "@trpc/server"
import {
  HttpResponse,
  http,
  type DefaultBodyType,
  type HttpHandler,
  type RequestHandlerOptions,
} from "msw"
import type { AppRouter } from "../../worker/trpc/router"

type MocksOf<R> = {
  [K in keyof R]: R[K] extends AnyTRPCProcedure
    ? (
        input: inferProcedureInput<R[K]>
      ) => inferProcedureOutput<R[K]> | Promise<inferProcedureOutput<R[K]>>
    : MocksOf<R[K]>
}
export type Mocks = MocksOf<AppRouter["_def"]["record"]>
type Some<T> = {
  [K in keyof T]?: T[K] extends (...input: never[]) => unknown
    ? T[K]
    : Some<T[K]>
}

export class MockError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}
/** The server's words for a refusal, outside tRPC. */
export async function inWords(
  answer: () => Promise<HttpResponse<DefaultBodyType>>
) {
  try {
    return await answer()
  } catch (error) {
    if (!(error instanceof MockError)) throw error
    const { status, code, message } = error
    return HttpResponse.json({ error: { code, message } }, { status })
  }
}

type Call = (input: unknown) => unknown
/** One handler for each call, or for the few that a test replaces. */
export function mockCalls(
  calls: Some<Mocks>,
  options?: RequestHandlerOptions
): HttpHandler[] {
  const flat = (group: object, path: string[]): [string, Call][] =>
    Object.entries(group).flatMap(([name, value]) =>
      typeof value === "function"
        ? [[[...path, name].join("."), value as Call]]
        : flat(value as object, [...path, name])
    )
  return flat(calls, []).map(([path, call]) =>
    http.all(
      `/api/trpc/${path}`,
      async ({ request }) => {
        const sent =
          request.method === "GET"
            ? new URL(request.url).searchParams.get("input")
            : await request.text()
        try {
          const data = await call(sent ? JSON.parse(sent) : undefined)
          return HttpResponse.json({ result: { data } })
        } catch (error) {
          if (!(error instanceof MockError)) throw error
          const { status, code, message } = error
          return HttpResponse.json(
            {
              error: {
                message,
                code: -32603,
                data: { httpStatus: status, code },
              },
            },
            { status }
          )
        }
      },
      options
    )
  )
}
