import { Link } from "@tanstack/react-router"
import {
  ChevronRightIcon,
  CodeXmlIcon,
  GlobeIcon,
  MailIcon,
  WorkflowIcon,
} from "lucide-react"
import type { RunSource, RunSummary } from "@shared/types"
import { useOwner } from "@/components/owner"
import { RunBadge, verdicts } from "@/components/verdict"
import { ago, duration, fullDate } from "@/lib/format"

export const sourceLook: Record<
  RunSource,
  { label: string; how: string; icon: typeof MailIcon }
> = {
  website: { label: "Website", how: "Sent by website", icon: GlobeIcon },
  email: { label: "Email", how: "Sent by email", icon: MailIcon },
  api: { label: "API", how: "Sent by API", icon: CodeXmlIcon },
  workflow: {
    label: "Workflow",
    how: "Started by another workflow",
    icon: WorkflowIcon,
  },
}

const noteOf = (run: RunSummary, owner: boolean, showWorkflow?: boolean) =>
  [
    showWorkflow && run.workflowName,
    owner && run.madeBy === "visitor" && "Sent by a visitor",
    owner && run.mode === "test" && "Test",
    // A visitor only needs it when the app was wrong
    run.expected &&
      (owner || (run.verdict && run.verdict !== run.expected)) &&
      `${owner ? "right" : "Right"} answer: ${verdicts[run.expected].label.toLowerCase()}`,
  ]
    .filter(Boolean)
    .join(", ")

export function RunList({
  runs,
  showWorkflow,
  compact,
}: {
  runs: RunSummary[]
  showWorkflow?: boolean
  /** Leaves out how long it took and how it was sent. */
  compact?: boolean
}) {
  const { owner } = useOwner()
  return (
    <ul className="@container divide-y overflow-hidden rounded-xl border bg-card">
      {runs.map((run) => {
        const { label, icon: Icon } = sourceLook[run.source]
        return (
          <li key={run.id}>
            <Link
              to="/runs/$id"
              params={{ id: run.id }}
              className="group grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 px-4 py-3 text-sm transition-colors outline-none hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset @xl:grid-cols-[6.5rem_1fr_auto_1rem]"
            >
              <RunBadge run={run} className="w-fit" />
              <span className="order-3 col-span-2 min-w-0 @xl:order-none @xl:col-span-1">
                <span className="line-clamp-2 wrap-anywhere @xl:line-clamp-1">
                  {run.reason ??
                    (run.status === "failed"
                      ? "The papers could not be checked."
                      : "Checking the papers now.")}
                </span>
                {noteOf(run, owner, showWorkflow) && (
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {noteOf(run, owner, showWorkflow)}
                  </span>
                )}
              </span>
              <span className="flex items-center gap-3 text-xs text-muted-foreground tabular-nums">
                {!compact && (
                  <>
                    <span className="hidden w-14 text-right @4xl:block">
                      {duration(run.durationMs)}
                    </span>
                    <span className="flex items-center gap-1.5 @4xl:w-20">
                      <Icon className="size-3.5" aria-hidden />
                      <span className="@max-xl:sr-only">{label}</span>
                    </span>
                  </>
                )}
                <time
                  dateTime={run.createdAt}
                  title={fullDate(run.createdAt)}
                  className="text-right @xl:w-24"
                >
                  {ago(run.createdAt)}
                </time>
              </span>
              <ChevronRightIcon
                aria-hidden
                className="hidden size-4 text-faint transition-transform group-hover:translate-x-0.5 @xl:block"
              />
            </Link>
          </li>
        )
      })}
    </ul>
  )
}
