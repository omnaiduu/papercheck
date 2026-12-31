// @ts-expect-error The types of Node are left out of the website on purpose.
import { Blob, File } from "node:buffer"
import { QueryClientProvider } from "@tanstack/react-query"
import { RouterProvider, createMemoryHistory } from "@tanstack/react-router"
import { cleanup, configure, render } from "@testing-library/react"
import { HttpResponse, http } from "msw"
import { setupServer } from "msw/node"
import { afterEach, vi } from "vitest"
import { ThemeProvider } from "@/components/theme-provider"
import { makeQueryClient } from "@/lib/queries"
import { makeHandlers } from "@/mocks/handlers"
import { makeRouter } from "@/router"

// The first page loads its code on demand. On a busy computer that takes longer than the usual second.
configure({ asyncUtilTimeout: 10_000 })

// jsdom has no layout, so these browser parts are missing.
vi.stubGlobal("matchMedia", (query: string) => ({
  matches: false,
  media: query,
  addEventListener() {},
  removeEventListener() {},
}))
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
)
// Requests are made by Node, which does not know the forms and files of jsdom.
const form = await new Response(new URLSearchParams()).formData()
vi.stubGlobal("FormData", form.constructor)
vi.stubGlobal("File", File)
// Of the same make as File: since Node 24 a File does not take the blob of jsdom, and holds "[object Blob]"
vi.stubGlobal("Blob", Blob)
vi.stubGlobal("scrollTo", () => {})
Element.prototype.scrollIntoView = () => {}
Element.prototype.hasPointerCapture = () => false

export const server = setupServer()
let clean = () => {}
afterEach(() => {
  cleanup()
  clean()
  server.resetHandlers()
  server.events.removeAllListeners()
  localStorage.clear()
})

/** Shows a page of the real app. Only the network is replaced. */
export async function open(
  path: string,
  options: Parameters<typeof makeHandlers>[0] = {},
  /** Answers that replace the made-up ones from the first request on. */
  instead: Parameters<typeof server.use> = []
) {
  server.use(
    ...makeHandlers({ wait: 0, ...options }),
    http.get("/samples/:name", () =>
      HttpResponse.arrayBuffer(new ArrayBuffer(8))
    )
  )
  server.use(...instead)
  const queryClient = makeQueryClient()
  clean = () => queryClient.clear()
  const router = makeRouter(
    queryClient,
    createMemoryHistory({ initialEntries: [path] })
  )
  await router.load()
  render(
    <ThemeProvider defaultTheme="dark">
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </ThemeProvider>
  )
  return router
}
