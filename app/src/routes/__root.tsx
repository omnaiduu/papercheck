import { noop } from "@tanstack/react-query"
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
    // Runs beside the loader of the page. Owners and visitors see different pages, so the session is awaited.
    loader: async ({ context }) => {
      void context.queryClient.query(healthQuery).catch(noop)
      await context.queryClient.query(sessionQuery).catch(noop)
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
