import { QueryClientProvider } from "@tanstack/react-query"
import { RouterProvider, createMemoryHistory } from "@tanstack/react-router"
import { cleanup, render } from "@testing-library/react"
import { setupServer } from "msw/node"
import { afterEach, vi } from "vitest"
import { ThemeProvider } from "@/components/theme-provider"
import { makeQueryClient } from "@/lib/queries"
import { makeHandlers } from "@/mocks/handlers"
import { makeRouter } from "@/router"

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
vi.stubGlobal("scrollTo", () => {})
Element.prototype.scrollIntoView = () => {}
Element.prototype.hasPointerCapture = () => false

export const server = setupServer()
let clean = () => {}
afterEach(() => {
  cleanup()
  clean()
  server.resetHandlers()
  localStorage.clear()
})

/** Shows a page of the real app. Only the network is replaced. */
export async function open(
  path: string,
  options: Parameters<typeof makeHandlers>[0] = {}
) {
  server.use(...makeHandlers({ wait: 0, ...options }))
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
