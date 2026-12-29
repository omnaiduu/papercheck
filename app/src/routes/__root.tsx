import type { QueryClient } from "@tanstack/react-query"
import {
  HeadContent,
  Outlet,
  createRootRouteWithContext,
} from "@tanstack/react-router"
import { AppShell } from "@/components/app-shell"
import { OwnerProvider } from "@/components/owner"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { healthQuery, sessionQuery } from "@/lib/queries"

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()(
  {
    // Not awaited: no page has to wait for these.
    loader: ({ context }) => {
      void context.queryClient.prefetchQuery(sessionQuery)
      void context.queryClient.prefetchQuery(healthQuery)
    },
    head: () => ({ meta: [{ title: "Papercheck" }] }),
    component: () => (
      <TooltipProvider>
        <HeadContent />
        <OwnerProvider>
          <AppShell>
            <Outlet />
          </AppShell>
        </OwnerProvider>
        <Toaster position="bottom-right" />
      </TooltipProvider>
    ),
  }
)
