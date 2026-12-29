import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { QueryClientProvider } from "@tanstack/react-query"
import { RouterProvider } from "@tanstack/react-router"
import { ThemeProvider } from "@/components/theme-provider"
import { makeQueryClient } from "@/lib/queries"
import { makeRouter } from "./router"
import "./index.css"

async function start() {
  // DEV is a compile-time constant, so the build drops the mocks completely.
  if (import.meta.env.DEV && import.meta.env.VITE_MOCK === "1") {
    const { startMocks } = await import("./mocks/browser")
    startMocks()
  }
  const queryClient = makeQueryClient()
  const router = makeRouter(queryClient)
  // The shell in index.html stays on screen until the first page has its data, or for 600 ms.
  await Promise.race([
    router.load().catch(() => {}),
    new Promise((done) => setTimeout(done, 600)),
  ])
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <ThemeProvider defaultTheme="dark">
        <QueryClientProvider client={queryClient}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </ThemeProvider>
    </StrictMode>
  )
}
void start()
