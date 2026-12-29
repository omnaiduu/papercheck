import { Link } from "@tanstack/react-router"
import {
  ChevronRightIcon,
  CodeXmlIcon,
  GlobeIcon,
  MailIcon,
} from "lucide-react"
import type { RunSource, RunSummary } from "@shared/types"
import { RunBadge, verdicts } from "@/components/verdict"
import { ago, duration, fullDate } from "@/lib/format"

export const sourceLook: Record<
  RunSource,
  { label: string; icon: typeof MailIcon }
> = {
  website: { label: "Website", icon: GlobeIcon },
  email: { label: "Email", icon: MailIcon },
  api: { label: "API", icon: CodeXmlIcon },
}

export function RunList({
  runs,
  showWorkflow,
}: {
  runs: RunSummary[]
  showWorkflow?: boolean
}) {
  return (
    <ul className="divide-y overflow-hidden rounded-xl border bg-card">
      {runs.map((run) => {
        const { label, icon: Icon } = sourceLook[run.source]
        return (
          <li key={run.id}>
            <Link
              to="/runs/$id"
              params={{ id: run.id }}
              className="group grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 px-4 py-3 text-sm transition-colors outline-none hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:grid-cols-[6.5rem_1fr_auto_1rem]"
            >
              <RunBadge run={run} className="w-fit" />
              <span className="order-3 col-span-2 min-w-0 sm:order-none sm:col-span-1">
                <span className="line-clamp-2 sm:line-clamp-1">
                  {run.reason ??
                    (run.status === "failed"
                      ? "The papers could not be checked."
                      : "Checking the papers now.")}
                </span>
                {(showWorkflow || run.mode === "test") && (
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {showWorkflow && run.workflowName}
                    {run.mode === "test" &&
                      (run.expected
                        ? `Test, right answer: ${verdicts[run.expected].label.toLowerCase()}`
                        : "Test")}
                  </span>
                )}
              </span>
              <span className="flex items-center gap-3 text-xs text-muted-foreground tabular-nums">
                <span className="hidden w-14 text-right lg:block">
                  {duration(run.durationMs)}
                </span>
                <span className="flex items-center gap-1.5 lg:w-20">
                  <Icon className="size-3.5" aria-hidden />
                  <span className="max-sm:sr-only">{label}</span>
                </span>
                <time
                  dateTime={run.createdAt}
                  title={fullDate(run.createdAt)}
                  className="text-right sm:w-24"
                >
                  {ago(run.createdAt)}
                </time>
              </span>
              <ChevronRightIcon
                aria-hidden
                className="hidden size-4 text-faint transition-transform group-hover:translate-x-0.5 sm:block"
              />
            </Link>
          </li>
        )
      })}
    </ul>
  )
}
