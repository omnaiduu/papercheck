import { getResponse } from "msw"
import { makeHandlers } from "./handlers"

/**
 * Answers /api calls inside the page, so no service worker file has to be shipped.
 * Add ?visitor or ?empty to the address to see those states.
 */
export function startMocks() {
  const real = window.fetch.bind(window)
  const query = new URLSearchParams(location.search)
  const handlers = makeHandlers({
    owner: !query.has("visitor"),
    empty: query.has("empty"),
  })
  window.fetch = async (input, init) => {
    const request = new Request(input, init)
    if (!new URL(request.url).pathname.startsWith("/api/"))
      return real(input, init)
    return (
      (await getResponse(handlers, request)) ??
      new Response(null, { status: 404 })
    )
  }
  console.info("Papercheck is using invented data (VITE_MOCK=1).")
}
