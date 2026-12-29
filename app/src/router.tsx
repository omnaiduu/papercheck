import type { QueryClient } from "@tanstack/react-query"
import { createRouter, type RouterHistory } from "@tanstack/react-router"
import { ErrorState, NotFoundState, PageSkeleton } from "@/components/page"
import { ApiFailure } from "@/lib/api"
import { routeTree } from "./routeTree.gen"

export function makeRouter(queryClient: QueryClient, history?: RouterHistory) {
  const router = createRouter({
    routeTree,
    history,
    context: { queryClient },
    defaultPreload: "intent",
    defaultPreloadStaleTime: 0, // TanStack Query decides what is fresh
    defaultPendingMs: 200,
    scrollRestoration: true,
    defaultPendingComponent: PageSkeleton,
    defaultErrorComponent: ({ error }) =>
      error instanceof ApiFailure && error.status === 404 ? (
        <NotFoundState />
      ) : (
        // Runs the loaders again. Resetting the error alone would only show it once more.
        <ErrorState
          error={error as Error}
          retry={() => void router.invalidate()}
        />
      ),
    defaultNotFoundComponent: NotFoundState,
  })
  return router
}
declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof makeRouter>
  }
}
