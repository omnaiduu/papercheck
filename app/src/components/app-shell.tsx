import { useEffect, useRef, type ReactNode } from "react"
import { useQuery } from "@tanstack/react-query"
import { Link, useMatches, useRouterState } from "@tanstack/react-router"
import { ChevronRightIcon, FlaskConicalIcon } from "lucide-react"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
} from "@/components/ui/breadcrumb"
import { Button } from "@/components/ui/button"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar"
import { healthQuery } from "@/lib/queries"
import { AppSidebar } from "@/components/app-sidebar"

/** After going to another page, reading and tabbing start there. Focus that is already inside the page stays. */
function useFocusOnNavigation() {
  const main = useRef<HTMLElement>(null)
  const path = useRouterState({ select: (s) => s.resolvedLocation?.pathname })
  const last = useRef(path)
  useEffect(() => {
    if (last.current && path !== last.current)
      if (!main.current?.contains(document.activeElement))
        main.current?.focus({ preventScroll: true })
    last.current = path
  }, [path])
  return main
}

export function AppShell({ children }: { children: ReactNode }) {
  const main = useFocusOnNavigation()
  return (
    <SidebarProvider>
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>
      <AppSidebar />
      <SidebarInset
        ref={main}
        id="main"
        tabIndex={-1}
        className="min-w-0 outline-none"
      >
        <TopBar />
        {children}
      </SidebarInset>
    </SidebarProvider>
  )
}

/** Small, but on every page: nobody should take a prepared answer for a real one. */
function PracticeMode() {
  const { data: health } = useQuery(healthQuery)
  if (!health?.fake) return null
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="ml-auto shrink-0 rounded-full border-dashed font-normal"
        >
          <FlaskConicalIcon data-icon="inline-start" />
          <span>
            Practice<span className="max-sm:sr-only"> mode</span>
          </span>
          <span className="text-muted-foreground max-lg:hidden">
            Prepared answers, not real readings
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 text-sm/6">
        No model reads the papers here. The sample papers have prepared answers.
        Any other paper comes back as not sure.
      </PopoverContent>
    </Popover>
  )
}

interface Crumb {
  label: string
  to: string
}
const crumbsOf = (data: unknown) =>
  (data as { crumbs?: Crumb[] } | undefined)?.crumbs

function TopBar() {
  const crumbs = useMatches({
    select: (matches) =>
      matches.findLast((m) => crumbsOf(m.loaderData))?.loaderData,
  })
  const trail = crumbsOf(crumbs) ?? []
  return (
    <div className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b bg-background px-3 sm:px-4">
      <SidebarTrigger />
      <Breadcrumb className="min-w-0">
        <BreadcrumbList className="flex-nowrap">
          {trail.map(({ label, to }, i) => (
            <BreadcrumbItem
              key={to}
              className={
                trail.length > 2 && i === 0
                  ? "hidden min-w-0 sm:inline-flex"
                  : trail.length > 2 && i === 2
                    ? "shrink-0"
                    : "min-w-0"
              }
            >
              {i > 0 && (
                <ChevronRightIcon
                  aria-hidden
                  className={
                    i === 1 && trail.length > 2
                      ? "hidden size-3.5 shrink-0 sm:block"
                      : "size-3.5 shrink-0"
                  }
                />
              )}
              {i === trail.length - 1 ? (
                <BreadcrumbPage className="truncate">{label}</BreadcrumbPage>
              ) : (
                <BreadcrumbLink asChild className="truncate">
                  <Link to={to}>{label}</Link>
                </BreadcrumbLink>
              )}
            </BreadcrumbItem>
          ))}
        </BreadcrumbList>
      </Breadcrumb>
      <PracticeMode />
    </div>
  )
}
