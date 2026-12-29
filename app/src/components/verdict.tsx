import {
  CircleCheckIcon,
  CircleHelpIcon,
  CircleSlashIcon,
  LoaderIcon,
  OctagonAlertIcon,
  type LucideIcon,
} from "lucide-react"
import type { Counts, RunSummary, Verdict, WorkflowStatus } from "@shared/types"
import { cn } from "@/lib/utils"

interface Look {
  label: string
  icon: LucideIcon
  text: string
  soft: string
  fill: string
}
/** One colour, one icon and one word for each answer, everywhere. */
export const verdicts: Record<Verdict, Look> = {
  pass: {
    label: "Pass",
    icon: CircleCheckIcon,
    text: "text-pass",
    soft: "bg-pass/10 border-pass/25",
    fill: "bg-(--fill-pass)",
  },
  problem: {
    label: "Problem",
    icon: OctagonAlertIcon,
    text: "text-problem",
    soft: "bg-problem/10 border-problem/25",
    fill: "bg-(--fill-problem)",
  },
  not_sure: {
    label: "Not sure",
    icon: CircleHelpIcon,
    text: "text-unsure",
    soft: "bg-unsure/10 border-unsure/25",
    fill: "bg-(--fill-unsure)",
  },
}
export const verdictList = ["pass", "problem", "not_sure"] as const

export function VerdictBadge({
  verdict,
  className,
}: {
  verdict: Verdict
  className?: string
}) {
  const { label, icon: Icon, text, soft } = verdicts[verdict]
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full border px-2 text-xs font-medium whitespace-nowrap",
        text,
        soft,
        className
      )}
    >
      <Icon className="size-3.5" aria-hidden />
      {label}
    </span>
  )
}

/** What a run shows in a list: its answer, or how far it got. A person's answer replaces the app's. */
export function RunBadge({
  run,
  className,
}: {
  run: Pick<RunSummary, "status" | "verdict">
  className?: string
}) {
  if (run.status === "done" && run.verdict)
    return <VerdictBadge verdict={run.verdict} className={className} />
  const failed = run.status === "failed"
  const Icon = failed ? CircleSlashIcon : LoaderIcon
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full border bg-muted px-2 text-xs font-medium whitespace-nowrap text-muted-foreground",
        className
      )}
    >
      <Icon className={cn("size-3.5", !failed && "animate-spin")} aria-hidden />
      {progress[run.status]}
    </span>
  )
}

/** "done" is only seen here for a moment, before the answer is there. */
const progress: Record<RunSummary["status"], string> = {
  queued: "Waiting",
  running: "Reading",
  done: "Reading",
  failed: "Stopped",
}

const statuses: Record<WorkflowStatus, { label: string; dot: string }> = {
  live: { label: "Live", dot: "bg-primary" },
  draft: { label: "Draft", dot: "border border-muted-foreground" },
  paused: { label: "Paused", dot: "bg-faint" },
}
export function StatusDot({ status }: { status: WorkflowStatus }) {
  return (
    <span
      aria-hidden
      className={cn("size-1.5 shrink-0 rounded-full", statuses[status].dot)}
    />
  )
}
export function StatusLabel({
  status,
  className,
}: {
  status: WorkflowStatus
  className?: string
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground",
        className
      )}
    >
      <StatusDot status={status} />
      {statuses[status].label}
    </span>
  )
}

export const parts = (counts: Counts) => [
  { key: "pass", ...verdicts.pass, n: counts.pass },
  { key: "problem", ...verdicts.problem, n: counts.problem },
  { key: "not_sure", ...verdicts.not_sure, n: counts.not_sure },
  {
    key: "failed",
    label: "Stopped",
    icon: CircleSlashIcon,
    text: "text-muted-foreground",
    n: counts.failed,
    fill: "bg-(--fill-failed)",
  },
]
/** The same counts in words: icon, answer, number. */
export function Counted({
  counts,
  className,
}: {
  counts: Counts
  className?: string
}) {
  return (
    <ul
      className={cn(
        "flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-muted-foreground tabular-nums",
        className
      )}
    >
      {parts(counts)
        .filter((p) => p.key !== "failed" || p.n > 0)
        .map((p) => (
          <li key={p.key} className="flex items-center gap-1.5">
            <p.icon className={cn("size-3.5", p.text)} aria-hidden />
            {p.label}{" "}
            <span className="font-medium text-foreground">
              {p.n.toLocaleString("en")}
            </span>
          </li>
        ))}
    </ul>
  )
}
export function VerdictBar({
  counts,
  className,
}: {
  counts: Counts
  className?: string
}) {
  const shown = parts(counts).filter((p) => p.n > 0)
  return (
    <div
      role="img"
      aria-label={
        shown.length
          ? shown.map((p) => `${p.label} ${p.n}`).join(", ")
          : "No results yet"
      }
      className={cn(
        "flex h-1.5 w-full gap-0.5 overflow-hidden rounded-full",
        className
      )}
    >
      {shown.length ? (
        shown.map((p) => (
          <span
            key={p.key}
            className={cn("min-w-1 rounded-[2px]", p.fill)}
            style={{ flexGrow: p.n, flexBasis: 0 }}
          />
        ))
      ) : (
        <span className="flex-1 bg-muted" />
      )}
    </div>
  )
}
