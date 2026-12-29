import { useQueryClient } from "@tanstack/react-query"
import { CheckIcon, ChevronDownIcon, LoaderIcon, XIcon } from "lucide-react"
import { Link } from "@tanstack/react-router"
import type { Delivery, RunDetail, RunStep } from "@shared/types"
import { actionIcons } from "@/components/actions-editor"
import { useOwner } from "@/components/owner"
import { Section } from "@/components/page"
import { sourceLook } from "@/components/run-list"
import { Button } from "@/components/ui/button"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import { Spinner } from "@/components/ui/spinner"
import { useAction } from "@/hooks/use-action"
import { useTargetName } from "@/hooks/use-target-name"
import { api } from "@/lib/api"
import { duration, plural } from "@/lib/format"
import { runQuery, unfinished } from "@/lib/queries"
import { cn } from "@/lib/utils"
import { stepNow } from "./view"

/** Open while the run works or when it stopped. After an answer the steps are only a detail. */
export function Steps({ run }: { run: RunDetail }) {
  if (run.status !== "done")
    return (
      <Section title="Steps">
        <StepList steps={run.steps} running={unfinished(run)} />
      </Section>
    )
  return (
    <Collapsible>
      <CollapsibleTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="group -ml-2 text-muted-foreground"
        >
          <ChevronDownIcon
            data-icon="inline-start"
            className="transition-transform group-data-[state=closed]:-rotate-90"
          />
          How it was checked, in {plural(run.steps.length, "step")}
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-3">
        <StepList steps={run.steps} running={false} />
        <Origin run={run} />
      </CollapsibleContent>
    </Collapsible>
  )
}

/** Where the papers came from. Versions and tests are the business of the owner. */
function Origin({ run }: { run: RunDetail }) {
  const { owner } = useOwner()
  const parts = [
    sourceLook[run.source].how,
    ...(owner
      ? [run.mode === "test" ? "Test" : "Real", `Rule version ${run.version}`]
      : []),
  ]
  return (
    <p className="mt-4 text-xs text-muted-foreground">{parts.join(" · ")}</p>
  )
}

const stepLooks = {
  running: {
    icon: LoaderIcon,
    label: "Running",
    className: "animate-spin text-primary",
  },
  failed: { icon: XIcon, label: "Failed", className: "text-problem" },
  done: { icon: CheckIcon, label: "Done", className: "text-muted-foreground" },
}
function StepList({ steps, running }: { steps: RunStep[]; running: boolean }) {
  if (steps.length === 0)
    return <p className="text-sm text-muted-foreground">Waiting to start.</p>
  return (
    <ol aria-busy={running}>
      {steps.map((s, i) => {
        const { icon: Icon, label, className } = stepLooks[s.status]
        return (
          <li
            key={s.seq}
            className="relative grid enter grid-cols-[1.75rem_1fr_auto] pb-4 text-sm last:pb-0"
          >
            {i < steps.length - 1 && (
              <span
                aria-hidden
                className="absolute top-5 bottom-0 left-2 w-px bg-border"
              />
            )}
            <Icon
              className={cn("size-4 translate-y-0.5", className)}
              aria-label={label}
            />
            <span className="min-w-0 break-words">
              {s.status === "running" ? stepNow[s.kind] : s.title}
              {s.detail && (
                <span className="block text-xs/5 text-muted-foreground">
                  {s.detail}
                </span>
              )}
            </span>
            <span className="pl-3 text-xs/5 text-muted-foreground tabular-nums">
              {s.ms !== null && duration(s.ms)}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

const messageText: Record<Delivery["status"], string> = {
  pending: "Sending",
  sent: "Sent",
  failed: "Not delivered",
  skipped_test: "Not sent, this was a test",
}
const workflowText: typeof messageText = {
  pending: "Starting",
  sent: "Started",
  failed: "Not started",
  skipped_test: "Not started, this was a test",
}
export function Deliveries({ run }: { run: RunDetail }) {
  const client = useQueryClient()
  const nameOf = useTargetName()
  const retry = useAction({
    mutationFn: (id: string) => api.retryDelivery(id),
    onSuccess: () =>
      client.invalidateQueries({ queryKey: runQuery(run.id).queryKey }),
  })
  if (run.deliveries.length === 0) return null
  return (
    <Section title="Actions">
      <ul className="divide-y rounded-xl border bg-card">
        {run.deliveries.map((d) => {
          const Icon = actionIcons[d.type]
          const next = d.type === "workflow"
          const started =
            next && run.started.find((r) => r.workflowId === d.target)
          return (
            <li
              key={d.id}
              className="flex items-start gap-3 px-3.5 py-2.5 text-sm"
            >
              <Icon
                className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                aria-hidden
              />
              <div className="min-w-0 flex-1">
                <p className="wrap-anywhere">
                  {started ? (
                    <Link
                      to="/runs/$id"
                      params={{ id: started.id }}
                      className="underline underline-offset-4"
                    >
                      {nameOf(d)}
                    </Link>
                  ) : (
                    nameOf(d)
                  )}
                </p>
                <p
                  className={cn(
                    "text-xs/5 text-muted-foreground",
                    d.status === "failed" && "text-problem"
                  )}
                >
                  {(next ? workflowText : messageText)[d.status]}
                  {d.attempts > 1 &&
                    ` after ${plural(d.attempts, "try", "tries")}`}
                  {d.status === "failed" && d.response && `. ${d.response}`}
                </p>
                {d.reply && <Reply delivery={d} />}
              </div>
              {run.canEdit && d.status === "failed" && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={retry.isPending}
                  onClick={() => void retry.run(d.id)}
                >
                  {retry.isPending && <Spinner />}
                  {next ? "Try again" : "Send again"}
                </Button>
              )}
            </li>
          )
        })}
      </ul>
    </Section>
  )
}

/** What the address wrote back. Text from outside, so it is never shown as a page. */
const Reply = ({ delivery }: { delivery: Delivery }) => (
  <Collapsible>
    <CollapsibleTrigger className="group flex items-center gap-1 rounded-sm text-xs/5 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
      <ChevronDownIcon
        className="size-3 transition-transform group-data-[state=closed]:-rotate-90"
        aria-hidden
      />
      What it answered
    </CollapsibleTrigger>
    <CollapsibleContent>
      <p className="mt-1.5 text-xs/5 text-muted-foreground">
        {delivery.response}
      </p>
      <pre
        tabIndex={0}
        className="mt-1.5 max-h-48 overflow-auto rounded-lg border bg-background p-2.5 font-mono text-xs/5 wrap-anywhere whitespace-pre-wrap"
      >
        {delivery.reply}
      </pre>
    </CollapsibleContent>
  </Collapsible>
)
