import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { Link, useRouterState } from "@tanstack/react-router"
import {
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
import type { WorkflowSummary } from "@shared/types"
import { useOwner } from "@/components/owner"
import { useTheme } from "@/components/theme-provider"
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
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  useSidebar,
} from "@/components/ui/sidebar"
import { StatusDot } from "@/components/verdict"
import { plural } from "@/lib/format"
import { easiestFirst } from "@/lib/samples"
import {
  RUNS_PER_PAGE,
  sessionQuery,
  waitingQuery,
  workflowsQuery,
} from "@/lib/queries"

function Mark({ className }: { className?: string }) {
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

export function AppSidebar() {
  const { data: workflows, isPending } = useQuery(workflowsQuery)
  const { owner } = useOwner()
  const { data: waiting } = useQuery({ ...waitingQuery, enabled: owner })
  const path = useRouterState({ select: (s) => s.location.pathname })
  const { setOpenMobile } = useSidebar()
  const close = () => setOpenMobile(false)
  // A visitor gets the workflows to try and their own. What other visitors made is on the home page.
  const isOurs = (w: WorkflowSummary) =>
    w.madeBy === "owner" || (!owner && w.canEdit)
  const mine = workflows?.filter(isOurs) ?? []
  const ours = owner
    ? mine
    : easiestFirst(mine).sort((a, b) => Number(b.canEdit) - Number(a.canEdit))
  const theirs = owner ? (workflows?.filter((w) => !isOurs(w)) ?? []) : []
  const [allTheirs, setAllTheirs] = useState(false)
  return (
    <Sidebar>
      <nav aria-label="Main" className="flex size-full min-h-0 flex-col">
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
              {owner && (
                <>
                  <SidebarMenuItem>
                    <SidebarMenuButton asChild isActive={path === "/review"}>
                      <Link to="/review" onClick={close}>
                        <InboxIcon />
                        <span>Needs review</span>
                      </Link>
                    </SidebarMenuButton>
                    {waiting && waiting.length > 0 && (
                      <SidebarMenuBadge className="rounded-full bg-primary/8 text-primary!">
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
                </>
              )}
            </SidebarMenu>
          </SidebarGroup>
          <SidebarGroup>
            <SidebarGroupLabel>
              {owner ? "Your workflows" : "Workflows to try"}
            </SidebarGroupLabel>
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
                {workflows && <WorkflowLinks list={ours} close={close} />}
                {workflows && ours.length === 0 && (
                  <li className="px-2 py-1 text-sm text-muted-foreground">
                    None yet
                  </li>
                )}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
          {theirs.length > 0 && (
            <SidebarGroup>
              <SidebarGroupLabel>Made by visitors</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  <WorkflowLinks
                    list={allTheirs ? theirs : theirs.slice(0, 3)}
                    close={close}
                  />
                  {theirs.length > 3 && (
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        className="text-muted-foreground"
                        aria-expanded={allTheirs}
                        onClick={() => setAllTheirs(!allTheirs)}
                      >
                        <span>{allTheirs ? "Show fewer" : "Show all"}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  )}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          )}
        </SidebarContent>
        <SidebarFooter className="p-3">
          <AccountMenu />
        </SidebarFooter>
      </nav>
    </Sidebar>
  )
}

function WorkflowLinks({
  list,
  close,
}: {
  list: WorkflowSummary[]
  close: () => void
}) {
  const path = useRouterState({ select: (s) => s.location.pathname })
  return list.map((w) => (
    <SidebarMenuItem key={w.id}>
      <SidebarMenuButton asChild isActive={path.split("/")[2] === w.id}>
        <Link to="/workflows/$id" params={{ id: w.id }} onClick={close}>
          {w.canEdit && (
            <span className="grid size-4 shrink-0 place-items-center">
              <StatusDot status={w.status} />
            </span>
          )}
          <span>{w.name}</span>
        </Link>
      </SidebarMenuButton>
    </SidebarMenuItem>
  ))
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
              {session?.pagesLeft != null
                ? `${plural(session.pagesLeft, "page")} left today`
                : "Demo on a free plan"}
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
