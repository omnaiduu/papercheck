import { useEffect, useRef, useState } from "react"
import { useForm } from "@tanstack/react-form"
import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query"
import { Link, createFileRoute } from "@tanstack/react-router"
import {
  CheckIcon,
  CircleSlashIcon,
  LightbulbIcon,
  LoaderIcon,
  MailIcon,
  PencilIcon,
  SparklesIcon,
  WebhookIcon,
  XIcon,
} from "lucide-react"
import { toast } from "sonner"
import { z } from "zod"
import type {
  Delivery,
  Finding,
  RunDetail,
  RunStep,
  Verdict,
} from "@shared/types"
import { useOwner } from "@/components/owner"
import { Page, Panel, Section } from "@/components/page"
import { PagesAndValues, type Editing } from "@/components/readings"
import { sourceLook } from "@/components/run-list"
import { Button } from "@/components/ui/button"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { verdicts } from "@/components/verdict"
import { VerdictChoice } from "@/components/verdict-choice"
import { api } from "@/lib/api"
import { duration, fullDate, plural } from "@/lib/format"
import { runQuery, refreshResults, unfinished } from "@/lib/queries"
import { cn } from "@/lib/utils"

export const Route = createFileRoute("/runs/$id")({
  loader: async ({ context, params: { id } }) => {
    const run = await context.queryClient.ensureQueryData(runQuery(id))
    return {
      crumbs: [
        { label: "Workflows", to: "/" },
        { label: run.workflowName, to: `/workflows/${run.workflowId}` },
        { label: "Result", to: `/runs/${id}` },
      ],
    }
  },
  head: () => ({ meta: [{ title: "Result · Papercheck" }] }),
  component: RunPage,
})
function RunPage() {
  const { id } = Route.useParams()
  return <Run key={id} id={id} />
}

function Run({ id }: { id: string }) {
  const client = useQueryClient()
  const { data: run } = useSuspenseQuery(runQuery(id))
  const [on, setOn] = useState(false)
  const [corrections, setCorrections] = useState<Record<string, string>>({})
  const editing: Editing = {
    on,
    corrections,
    set: (ref, value) =>
      setCorrections((old) => {
        const next = { ...old }
        if (value === null) delete next[ref]
        else next[ref] = value
        return next
      }),
  }
  const running = unfinished(run)
  const wasRunning = useRef(running)
  useEffect(() => {
    // Lists and counts are out of date the moment a run ends.
    if (wasRunning.current && !running) {
      void refreshResults(client, run.workflowId)
    }
    wasRunning.current = running
  }, [running, client, run.workflowId])

  const touched = new Map<string, "problem" | "not_sure">()
  // Doubts first, so that a problem about the same value wins.
  for (const verdict of ["not_sure", "problem"] as const)
    for (const f of run.evaluation?.findings ?? [])
      if (f.verdict === verdict) f.refs.forEach((r) => touched.set(r, verdict))
  return (
    <Page className="max-w-[1240px]">
      <Hero run={run} />
      <div className="mt-8 grid grid-cols-[minmax(0,1fr)] gap-10 xl:grid-cols-[minmax(0,1fr)_19rem]">
        <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-10">
          {run.evaluation && run.evaluation.findings.length > 0 && (
            <Findings run={run} />
          )}
          <Section
            title="Papers and values"
            action={
              on && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setOn(false)
                    setCorrections({})
                  }}
                >
                  Stop correcting
                </Button>
              )
            }
          >
            <PagesAndValues run={run} editing={editing} touched={touched} />
          </Section>
        </div>
        <aside className="grid grid-cols-[minmax(0,1fr)] content-start gap-8 md:max-xl:grid-cols-2">
          {!running && (
            <Review
              run={run}
              editing={editing}
              startEditing={() => setOn(true)}
              saved={() => {
                setOn(false)
                setCorrections({})
              }}
            />
          )}
          <Timeline steps={run.steps} running={running} />
          {run.deliveries.length > 0 && <Deliveries run={run} />}
        </aside>
      </div>
    </Page>
  )
}

function Hero({ run }: { run: RunDetail }) {
  const running = unfinished(run)
  const final = run.review?.verdict ?? run.verdict
  const look = final ? verdicts[final] : null
  const Icon = look?.icon ?? (running ? LoaderIcon : CircleSlashIcon)
  const now = run.steps.findLast((s) => s.status === "running")
  const { label: source } = sourceLook[run.source]
  const first =
    run.review &&
    (run.verdict ? verdicts[run.verdict].label.toLowerCase() : "no answer")
  return (
    <header>
      <div
        className={cn(
          "rounded-2xl border p-5 sm:p-7",
          look ? look.soft : "bg-card"
        )}
        aria-live="polite"
      >
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div key={final ?? run.status} className="min-w-0 enter">
            <h1
              className={cn(
                "flex items-center gap-2.5 text-3xl font-semibold tracking-tight",
                look?.text
              )}
            >
              <Icon
                className={cn("size-7", running && "animate-spin")}
                strokeWidth={2.2}
                aria-hidden
              />
              {look?.label ??
                (running ? "Checking" : "Stopped before an answer")}
            </h1>
            <p className="mt-3 max-w-[60ch] text-base/7 text-pretty">
              {run.review
                ? run.review.note || "A person set this answer."
                : (run.reason ??
                  run.error ??
                  (now ? `${now.title}.` : "Waiting to start."))}
            </p>
            {run.review && (
              <p className="mt-1 text-sm text-muted-foreground">
                Set by a person on {fullDate(run.review.at)}. The app's answer
                was {first}
                {run.reason ? `: ${run.reason}` : "."}
              </p>
            )}
          </div>
          {!running && <ExplainButton run={run} />}
        </div>
        {run.explanation && <ExplanationNote run={run} />}
      </div>
      <dl className="mt-4 flex flex-wrap gap-x-5 gap-y-1 px-1 text-xs text-muted-foreground tabular-nums">
        <div>
          <dt className="sr-only">Workflow</dt>
          <dd>
            <Link
              to="/workflows/$id"
              params={{ id: run.workflowId }}
              className="text-foreground underline-offset-4 hover:underline"
            >
              {run.workflowName}
            </Link>
            , version {run.version}
          </dd>
        </div>
        <div>
          <dt className="sr-only">Kind</dt>
          <dd>{run.mode === "test" ? "Test run" : "Live run"}</dd>
        </div>
        <div>
          <dt className="sr-only">Source</dt>
          <dd>
            Sent by {run.source === "api" ? source : source.toLowerCase()}
          </dd>
        </div>
        <div>
          <dt className="sr-only">Started</dt>
          <dd>{fullDate(run.createdAt)}</dd>
        </div>
        {run.durationMs !== null && (
          <div>
            <dt className="sr-only">Time taken</dt>
            <dd>{duration(run.durationMs)}</dd>
          </div>
        )}
        {run.expected && (
          <div
            className={cn(
              "flex items-center gap-1 font-medium",
              !running &&
                (run.verdict === run.expected ? "text-pass" : "text-problem")
            )}
          >
            {!running &&
              (run.verdict === run.expected ? (
                <CheckIcon className="size-3.5" aria-hidden />
              ) : (
                <XIcon className="size-3.5" aria-hidden />
              ))}
            <dt className="sr-only">Right answer</dt>
            <dd>
              {running
                ? "Right answer: "
                : run.verdict === run.expected
                  ? "Right: you expected "
                  : "Wrong: you expected "}
              {verdicts[run.expected].label.toLowerCase()}
            </dd>
          </div>
        )}
      </dl>
    </header>
  )
}

function ExplainButton({ run }: { run: RunDetail }) {
  const client = useQueryClient()
  const { asOwner, report } = useOwner()
  const explain = useMutation({
    mutationFn: () => api.explainRun(run.id),
    onSuccess: (explanation) =>
      client.setQueryData(
        runQuery(run.id).queryKey,
        (old) => old && { ...old, explanation }
      ),
    onError: report,
  })
  const wrongTest = run.expected !== null && run.expected !== run.verdict
  if (run.explanation || (run.verdict === "pass" && !wrongTest)) return null
  return (
    <Button
      variant="outline"
      size="lg"
      className="w-fit shrink-0"
      disabled={explain.isPending}
      onClick={() => asOwner("ask for an explanation", () => explain.mutate())}
    >
      {explain.isPending ? (
        <Spinner />
      ) : (
        <SparklesIcon data-icon="inline-start" />
      )}
      Explain what went wrong
    </Button>
  )
}
function ExplanationNote({ run }: { run: RunDetail }) {
  const { summary, suggestion } = run.explanation!
  return (
    <div className="mt-6 grid max-w-[68ch] enter gap-3 border-t pt-5 text-sm/6">
      <p className="grid grid-cols-[1.5rem_1fr]">
        <SparklesIcon className="mt-1 size-4 text-primary" aria-hidden />
        <span>
          <span className="sr-only">What went wrong: </span>
          {summary}
        </span>
      </p>
      <p className="grid grid-cols-[1.5rem_1fr]">
        <LightbulbIcon className="mt-1 size-4 text-primary" aria-hidden />
        <span>
          <span className="font-medium">What to do: </span>
          {suggestion}
        </span>
      </p>
    </div>
  )
}

const order: Record<Verdict, number> = { problem: 0, not_sure: 1, pass: 2 }
function Findings({ run }: { run: RunDetail }) {
  const findings = [...run.evaluation!.findings].sort(
    (a, b) => order[a.verdict] - order[b.verdict]
  )
  return (
    <Section title="What was found">
      <Panel>
        <ul className="divide-y">
          {findings.map((f, i) => (
            <FindingRow key={i} finding={f} run={run} />
          ))}
        </ul>
      </Panel>
    </Section>
  )
}
function FindingRow({ finding, run }: { finding: Finding; run: RunDetail }) {
  const { icon: Icon, text, label } = verdicts[finding.verdict]
  const answer = finding.opinion
    ? (run.answers.find((a) => finding.refs.includes(a.id)) ??
      (run.answers.length === 1 ? run.answers[0] : undefined))
    : undefined
  return (
    <li className="grid grid-cols-[1.75rem_1fr] px-4 py-3 text-sm/6">
      <Icon className={cn("mt-1 size-4", text)} aria-hidden />
      <div>
        <span className="sr-only">{label}: </span>
        {finding.text}
        {finding.opinion && (
          <span className="ml-2 inline-flex translate-y-[-1px] items-center gap-1 rounded-full border px-2 align-middle text-xs/5 text-muted-foreground">
            <SparklesIcon className="size-3" aria-hidden />
            AI opinion
          </span>
        )}
        {answer && (answer.reason || answer.evidence) && (
          <div className="mt-1 text-muted-foreground">
            {answer.reason}
            {answer.evidence && (
              <q className="mt-1 block border-l-2 pl-3 text-foreground/80">
                {answer.evidence}
              </q>
            )}
          </div>
        )}
      </div>
    </li>
  )
}

function Timeline({ steps, running }: { steps: RunStep[]; running: boolean }) {
  return (
    <Section title="Steps">
      <ol aria-busy={running}>
        {steps.map((s, i) => (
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
            <span className="grid size-4 translate-y-0.5 place-items-center">
              {s.status === "running" ? (
                <LoaderIcon
                  className="size-4 animate-spin text-primary"
                  aria-label="Running"
                />
              ) : s.status === "failed" ? (
                <XIcon className="size-4 text-problem" aria-label="Failed" />
              ) : (
                <CheckIcon
                  className="size-4 text-muted-foreground"
                  aria-label="Done"
                />
              )}
            </span>
            <span className="min-w-0">
              <span className="block break-words">{s.title}</span>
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
        ))}
        {steps.length === 0 && (
          <li className="text-sm text-muted-foreground">Waiting to start.</li>
        )}
      </ol>
    </Section>
  )
}

const deliveryText: Record<Delivery["status"], string> = {
  pending: "Sending",
  sent: "Sent",
  failed: "Not delivered",
  skipped_test: "Not sent, this was a test",
}
function Deliveries({ run }: { run: RunDetail }) {
  const client = useQueryClient()
  const { asOwner, report } = useOwner()
  const retry = useMutation({
    mutationFn: (id: string) => api.retryDelivery(id),
    onSuccess: () =>
      client.invalidateQueries({ queryKey: runQuery(run.id).queryKey }),
    onError: report,
  })
  return (
    <Section title="Actions">
      <ul className="grid gap-4">
        {run.deliveries.map((d) => {
          const Icon = d.type === "email" ? MailIcon : WebhookIcon
          return (
            <li
              key={d.id}
              className="grid grid-cols-[1.75rem_1fr_auto] items-start text-sm"
            >
              <Icon
                className="mt-0.5 size-4 text-muted-foreground"
                aria-hidden
              />
              <div className="min-w-0">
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
              {d.status === "failed" && (
                <Button
                  variant="outline"
                  size="xs"
                  disabled={retry.isPending}
                  onClick={() =>
                    asOwner("send this again", () => retry.mutate(d.id))
                  }
                >
                  {retry.isPending && <Spinner className="size-3" />}Retry
                </Button>
              )}
            </li>
          )
        })}
      </ul>
    </Section>
  )
}

function Review({
  run,
  editing,
  startEditing,
  saved,
}: {
  run: RunDetail
  editing: Editing
  startEditing: () => void
  saved: () => void
}) {
  const client = useQueryClient()
  const { asOwner, report } = useOwner()
  const [open, setOpen] = useState(run.needsReview)
  const count = Object.keys(editing.corrections).length
  const form = useForm({
    defaultValues: {
      verdict: run.review?.verdict ?? (null as Verdict | null),
      note: run.review?.note ?? "",
    },
    validators: {
      onSubmit: z.object({
        verdict: z
          .enum(["pass", "problem", "not_sure"])
          .nullable()
          .refine((v) => v !== null, "Choose an answer."),
        note: z.string(),
      }),
    },
    onSubmit: ({ value }) =>
      asOwner("review a result", async () => {
        try {
          const next = await api.reviewRun(run.id, {
            verdict: value.verdict!,
            note: value.note.trim(),
            ...(count ? { corrections: editing.corrections } : {}),
          })
          client.setQueryData(runQuery(run.id).queryKey, next)
          void refreshResults(client, run.workflowId)
          toast.success("Review saved.")
          setOpen(false)
          saved()
        } catch (error) {
          report(error as Error)
        }
      }),
  })
  if (!open)
    return (
      <Section title="Review">
        <p className="mb-3 text-sm/6 text-muted-foreground">
          {run.review
            ? "A person has checked this result."
            : "If you looked at the paper and disagree, set the answer yourself."}
        </p>
        <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
          {run.review ? "Change the review" : "Review this result"}
        </Button>
      </Section>
    )
  return (
    <section
      aria-label="Review"
      className={cn(
        "rounded-xl border bg-card p-4",
        run.needsReview && "border-unsure/40"
      )}
    >
      <h2 className="font-medium">
        {run.needsReview ? "This one needs you" : "Review"}
      </h2>
      <p className="mt-1 text-sm/6 text-muted-foreground">
        Look at the paper, then set the answer. The app's own answer is kept.
      </p>
      <form
        className="mt-4 grid gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          void form.handleSubmit()
        }}
      >
        <form.Field name="verdict">
          {(field) => (
            <Field data-invalid={field.state.meta.errors.length > 0}>
              <FieldLabel id="review-verdict">Your answer</FieldLabel>
              <VerdictChoice
                labelledBy="review-verdict"
                value={field.state.value}
                onChange={field.handleChange}
              />
              <FieldError errors={field.state.meta.errors} />
            </Field>
          )}
        </form.Field>
        {run.readings && (
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="text-muted-foreground" aria-live="polite">
              {editing.on
                ? count
                  ? `${plural(count, "value")} corrected`
                  : "Type over a wrong value"
                : "Was a value read wrong?"}
            </span>
            {!editing.on && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={startEditing}
              >
                <PencilIcon data-icon="inline-start" />
                Correct
              </Button>
            )}
          </div>
        )}
        <form.Field name="note">
          {(field) => (
            <Field>
              <FieldLabel htmlFor="review-note">Note</FieldLabel>
              <Textarea
                id="review-note"
                rows={2}
                placeholder="What you saw on the paper"
                value={field.state.value}
                onChange={(e) => field.handleChange(e.target.value)}
              />
            </Field>
          )}
        </form.Field>
        <form.Subscribe selector={(s) => s.isSubmitting}>
          {(busy) => (
            <Button type="submit" disabled={busy}>
              {busy && <Spinner />}Save review
            </Button>
          )}
        </form.Subscribe>
      </form>
    </section>
  )
}
