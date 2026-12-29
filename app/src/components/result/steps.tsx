import { useQueryClient } from "@tanstack/react-query"
import {
  CheckIcon,
  ChevronDownIcon,
  LoaderIcon,
  MailIcon,
  WebhookIcon,
  XIcon,
} from "lucide-react"
import type { Delivery, RunDetail, RunStep } from "@shared/types"
import { useOwner } from "@/components/owner"
import { Section } from "@/components/page"
import { Button } from "@/components/ui/button"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import { Spinner } from "@/components/ui/spinner"
import { useAction } from "@/hooks/use-action"
import { api } from "@/lib/api"
import { duration, plural } from "@/lib/format"
import { runQuery, unfinished } from "@/lib/queries"
import { cn } from "@/lib/utils"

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
      </CollapsibleContent>
    </Collapsible>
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
              {s.title}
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

const deliveryText: Record<Delivery["status"], string> = {
  pending: "Sending",
  sent: "Sent",
  failed: "Not delivered",
  skipped_test: "Not sent, this was a test",
}
export function Deliveries({ run }: { run: RunDetail }) {
  const client = useQueryClient()
  const { owner } = useOwner()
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
          const Icon = d.type === "email" ? MailIcon : WebhookIcon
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
                <p className="break-all">{d.target}</p>
                <p
                  className={cn(
                    "text-xs/5 text-muted-foreground",
                    d.status === "failed" && "text-problem"
                  )}
                >
                  {deliveryText[d.status]}
                  {d.attempts > 1 &&
                    ` after ${plural(d.attempts, "try", "tries")}`}
                  {d.status === "failed" && d.response && `. ${d.response}`}
                </p>
              </div>
              {owner && d.status === "failed" && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={retry.isPending}
                  onClick={() => void retry.run(d.id)}
                >
                  {retry.isPending && <Spinner />}Send again
                </Button>
              )}
            </li>
          )
        })}
      </ul>
    </Section>
  )
}
