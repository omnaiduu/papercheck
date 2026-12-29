import type { CSSProperties, ReactNode } from "react"
import { useQuery } from "@tanstack/react-query"
import { Link, useMatches, useRouterState } from "@tanstack/react-router"
import {
  ChevronRightIcon,
  ChevronsUpDownIcon,
  InboxIcon,
  KeyRoundIcon,
  LayersIcon,
  LogOutIcon,
  MonitorIcon,
  MoonIcon,
  PlusIcon,
  Settings2Icon,
  SunIcon,
} from "lucide-react"
import { useOwner } from "@/components/owner"
import { useTheme } from "@/components/theme-provider"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
} from "@/components/ui/breadcrumb"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar"
import { StatusDot } from "@/components/verdict"
import { plural } from "@/lib/format"
import {
  RUNS_PER_PAGE,
  healthQuery,
  sessionQuery,
  waitingQuery,
  workflowsQuery,
} from "@/lib/queries"

export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <rect width="32" height="32" rx="8" className="fill-primary" />
      <path d="M10 7h8.5L23 11.5V25H10z" className="fill-primary-foreground" />
      <path
        d="m13 17.2 2.6 2.6 4.6-5.2"
        fill="none"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="stroke-primary"
      />
    </svg>
  )
}

export function AppShell({ children }: { children: ReactNode }) {
  const { data: health } = useQuery(healthQuery)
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
        className="min-w-0"
        id="main"
        tabIndex={-1}
        style={
          {
            "--top-height": health?.fake ? "5.5rem" : "3.5rem",
          } as CSSProperties
        }
      >
        <TopBar />
        {health?.fake && (
          <p className="flex h-8 shrink-0 items-center border-b bg-muted/40 px-4 text-xs whitespace-nowrap text-muted-foreground sm:px-6 lg:px-8">
            Practice mode: prepared answers, not real readings.
          </p>
        )}
        {children}
      </SidebarInset>
    </SidebarProvider>
  )
}

export interface Crumb {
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
                i === 0 && trail.length > 2
                  ? "hidden min-w-0 sm:inline-flex"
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
    </div>
  )
}

function AppSidebar() {
  const { data: workflows, isPending } = useQuery(workflowsQuery)
  const { data: waiting } = useQuery(waitingQuery)
  const path = useRouterState({ select: (s) => s.location.pathname })
  const { setOpenMobile } = useSidebar()
  const close = () => setOpenMobile(false)
  return (
    <Sidebar>
      <SidebarHeader className="h-14 justify-center px-4">
        <Link
          to="/"
          onClick={close}
          className="flex w-fit items-center gap-2.5 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Mark className="size-6" />
          <span className="text-[0.95rem] font-semibold tracking-tight">
            Papercheck
          </span>
        </Link>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton asChild isActive={path === "/"}>
                <Link to="/" onClick={close}>
                  <LayersIcon />
                  <span>Workflows</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton asChild isActive={path === "/review"}>
                <Link to="/review" onClick={close}>
                  <InboxIcon />
                  <span>Needs review</span>
                </Link>
              </SidebarMenuButton>
              {waiting && waiting.length > 0 && (
                <SidebarMenuBadge className="rounded-full bg-primary/15 text-primary!">
                  {waiting.length}
                  {waiting.length >= RUNS_PER_PAGE && "+"}
                </SidebarMenuBadge>
              )}
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton asChild isActive={path === "/settings"}>
                <Link to="/settings" onClick={close}>
                  <Settings2Icon />
                  <span>Settings</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>
        <SidebarGroup>
          <SidebarGroupLabel>Your workflows</SidebarGroupLabel>
          <SidebarGroupAction asChild title="New workflow">
            <Link to="/workflows/new" onClick={close}>
              <PlusIcon />
              <span className="sr-only">New workflow</span>
            </Link>
          </SidebarGroupAction>
          <SidebarGroupContent>
            <SidebarMenu>
              {isPending &&
                [0, 1, 2].map((n) => (
                  <SidebarMenuItem key={n}>
                    <SidebarMenuSkeleton />
                  </SidebarMenuItem>
                ))}
              {workflows?.map((w) => (
                <SidebarMenuItem key={w.id}>
                  <SidebarMenuButton
                    asChild
                    isActive={path.startsWith(`/workflows/${w.id}`)}
                  >
                    <Link
                      to="/workflows/$id"
                      params={{ id: w.id }}
                      onClick={close}
                    >
                      <span className="grid size-4 shrink-0 place-items-center">
                        <StatusDot status={w.status} />
                      </span>
                      <span>{w.name}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
              {workflows?.length === 0 && (
                <li className="px-2 py-1 text-sm text-muted-foreground">
                  None yet
                </li>
              )}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter className="p-3">
        <AccountMenu />
      </SidebarFooter>
    </Sidebar>
  )
}

function AccountMenu() {
  const { data: session } = useQuery(sessionQuery)
  const { owner, signIn, signOut } = useOwner()
  const { theme, setTheme } = useTheme()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <SidebarMenuButton size="lg" className="border">
          <span className="grid min-w-0 flex-1 leading-tight">
            <span className="truncate font-medium">
              {owner ? "Owner" : "Visitor"}
            </span>
            <span className="truncate text-xs text-muted-foreground tabular-nums">
              {session
                ? `${plural(session.pagesLeft, "page")} left today`
                : "Account and theme"}
            </span>
          </span>
          <ChevronsUpDownIcon className="text-muted-foreground" />
        </SidebarMenuButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="top"
        align="start"
        className="w-(--radix-dropdown-menu-trigger-width) min-w-48"
      >
        {owner ? (
          <DropdownMenuItem onSelect={signOut}>
            <LogOutIcon />
            Sign out
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem onSelect={signIn}>
            <KeyRoundIcon />
            Owner sign in
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuLabel>Theme</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={theme}
          onValueChange={(v) => setTheme(v as typeof theme)}
        >
          <DropdownMenuRadioItem value="dark">
            <MoonIcon />
            Dark
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="light">
            <SunIcon />
            Light
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="system">
            <MonitorIcon />
            Same as device
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
