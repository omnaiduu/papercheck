import { useQueryClient } from "@tanstack/react-query"
import { Link, useRouterState } from "@tanstack/react-router"
import {
  CheckIcon,
  CircleSlashIcon,
  LightbulbIcon,
  LoaderIcon,
  SparklesIcon,
  XIcon,
} from "lucide-react"
import { usesToday } from "@shared/day"
import type { Finding, RunDetail, RunLink } from "@shared/types"
import { Panel, Section } from "@/components/page"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { verdicts } from "@/components/verdict"
import { useAction } from "@/hooks/use-action"
import { api } from "@/lib/api"
import { day, duration, fullDate } from "@/lib/format"
import { runQuery, unfinished } from "@/lib/queries"
import { cn } from "@/lib/utils"
import { useOwner } from "@/components/owner"
import { sortedFindings, stepNow, type ResultView } from "./view"

/** The answer first, in one word, then the one sentence that matters most. */
export function Answer({ run }: { run: RunDetail }) {
  const running = unfinished(run)
  const final = run.review?.verdict ?? run.verdict
  const look = final ? verdicts[final] : null
  const Icon = look?.icon ?? (running ? LoaderIcon : CircleSlashIcon)
  const now = run.steps.findLast((s) => s.status === "running")
  const own = run.verdict
    ? `The app's answer was ${verdicts[run.verdict].label.toLowerCase()}`
    : "The app had no answer"
  const reason = run.review
    ? run.review.note || "A person set this answer."
    : (run.reason ??
      run.error ??
      (now ? `${stepNow[now.kind]}.` : "Waiting to start."))
  return (
    <header>
      <div
        className={cn("rounded-xl border p-5 sm:p-6", look?.soft ?? "bg-card")}
      >
        <div key={final ?? run.status} className="enter" aria-live="polite">
          <h1
            className={cn(
              "flex items-center gap-3 text-4xl font-semibold tracking-tight",
              look?.text,
              !look && "text-3xl"
            )}
          >
            <Icon
              className={cn("size-8 shrink-0", running && "animate-spin")}
              strokeWidth={2.2}
              aria-hidden
            />
            {look?.label ?? (running ? "Checking" : "Stopped, no answer")}
          </h1>
          <p className="mt-3 max-w-[60ch] text-lg/7 text-pretty wrap-anywhere">
            {reason}
          </p>
          {running && (
            <p className="mt-1 text-sm/6 text-muted-foreground">
              This can take a minute.
            </p>
          )}
        </div>
        {run.review && (
          <p className="mt-2 text-sm/6 text-muted-foreground">
            Set by a person on {fullDate(run.review.at)}. {own}
            {run.reason ? `: ${run.reason}` : "."}
          </p>
        )}
        {run.explanation ? <Explained run={run} /> : <Explain run={run} />}
      </div>
      <Facts run={run} />
    </header>
  )
}

function Facts({ run }: { run: RunDetail }) {
  const { owner } = useOwner()
  const seenBefore = useRouterState({
    select: (s) => s.location.state.seenBefore,
  })
  const right = run.verdict === run.expected
  const facts: [string, React.ReactNode][] = [
    ...(owner && run.mode === "test"
      ? [["Kind", "Test"] as [string, string]]
      : []),
    ...(run.startedBy
      ? [
          ["Sent", <RunLinkText before="Started by" run={run.startedBy} />] as [
            string,
            React.ReactNode,
          ],
        ]
      : []),
    ...run.started.map((next): [string, React.ReactNode] => [
      "Next workflow",
      <RunLinkText before="Started" run={next} />,
    ]),
    ["Started", fullDate(run.createdAt)],
    ...(usesToday(run.definition)
      ? [
          ["Today in the rule", `“Today” was ${day(run.today, true)}`] as [
            string,
            string,
          ],
        ]
      : []),
    ...(run.durationMs === null
      ? []
      : [["Time taken", duration(run.durationMs)] as [string, string]]),
  ]
  return (
    <>
      {seenBefore && (
        <p className="mt-3 px-1 text-sm text-muted-foreground">
          This sample was checked earlier today. This is that result.
        </p>
      )}
      {/* A check that stopped has no answer, so it is not a wrong one. */}
      {run.expected && run.verdict && (
        <p
          className={cn(
            "mt-3 flex items-center gap-1.5 px-1 text-sm font-medium",
            right ? "text-pass" : "text-problem"
          )}
        >
          {right ? (
            <CheckIcon className="size-4" aria-hidden />
          ) : (
            <XIcon className="size-4" aria-hidden />
          )}
          {right
            ? "This is correct. The right answer is: "
            : "This looks wrong. The right answer is: "}
          {verdicts[run.expected].label.toLowerCase()}
        </p>
      )}
      <dl className="mt-3 flex flex-wrap gap-x-4 gap-y-1 px-1 text-xs text-muted-foreground tabular-nums">
        {facts.map(([name, value], i) => (
          <div key={i} className="wrap-anywhere">
            <dt className="sr-only">{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </>
  )
}

const RunLinkText = ({ before, run }: { before: string; run: RunLink }) => (
  <>
    {before}{" "}
    <Link
      to="/runs/$id"
      params={{ id: run.id }}
      className="text-foreground underline-offset-4 hover:underline"
    >
      {run.workflowName}
    </Link>
  </>
)

function Explain({ run }: { run: RunDetail }) {
  const client = useQueryClient()
  const explain = useAction({
    mutationFn: () => api.explainRun(run.id),
    onSuccess: (explanation) =>
      client.setQueryData(
        runQuery(run.id).queryKey,
        (old) => old && { ...old, explanation }
      ),
  })
  const wrongTest = run.expected !== null && run.expected !== run.verdict
  if (!run.canEdit || unfinished(run) || (run.verdict === "pass" && !wrongTest))
    return null
  return (
    <Button
      variant="outline"
      className="mt-5"
      disabled={explain.isPending}
      onClick={() => void explain.run()}
    >
      {explain.isPending ? (
        <Spinner />
      ) : (
        <SparklesIcon data-icon="inline-start" />
      )}
      Explain in simple words
    </Button>
  )
}
function Explained({ run }: { run: RunDetail }) {
  const { summary, suggestion } = run.explanation!
  // The reason is already above, so it is not said again
  const more = run.reason ? summary.replace(run.reason, "").trim() : summary
  return (
    <div className="mt-5 grid max-w-[68ch] enter gap-2.5 border-t border-foreground/10 pt-4 text-sm/6">
      {(more || !suggestion) && (
        <p className="flex gap-2.5">
          <SparklesIcon
            className="mt-1 size-4 shrink-0 text-muted-foreground"
            aria-hidden
          />
          <span>
            <span className="sr-only">In simple words: </span>
            {more || summary}
          </span>
        </p>
      )}
      {suggestion && (
        <p className="flex gap-2.5">
          <LightbulbIcon
            className="mt-1 size-4 shrink-0 text-muted-foreground"
            aria-hidden
          />
          <span>
            <span className="font-medium">What to do: </span>
            {suggestion}
          </span>
        </p>
      )}
    </div>
  )
}

/** Every part of the rule and how it came out. Left out when it would only repeat the reason. */
export function Findings({ view }: { view: ResultView }) {
  const findings = sortedFindings(view.run)
  const [only] = findings
  if (
    !only ||
    (findings.length === 1 && !only.opinion && only.text === view.run.reason)
  )
    return null
  return (
    <Section title="What was checked">
      <Panel className="overflow-hidden">
        <ul className="divide-y">
          {findings.map((f, i) => (
            <FindingRow key={i} finding={f} view={view} />
          ))}
        </ul>
      </Panel>
    </Section>
  )
}
function FindingRow({ finding, view }: { finding: Finding; view: ResultView }) {
  const { refs, opinion, verdict } = finding
  const { answers } = view.run
  const { icon: Icon, text, label } = verdicts[verdict]
  const answer = opinion
    ? (answers.find((a) => refs.includes(a.id)) ??
      (answers.length === 1 ? answers[0] : undefined))
    : undefined
  const saysReason =
    answer && finding.text.includes(answer.reason.trim().replace(/\.$/, ""))
  return (
    <li
      onMouseEnter={() => view.link(refs)}
      onMouseLeave={() => view.link([])}
      className={cn(
        "flex gap-3 px-3.5 py-2.5 text-sm/6 transition-colors",
        view.linked.some((r) => refs.includes(r)) && "bg-primary/10"
      )}
    >
      <Icon className={cn("mt-1 size-4 shrink-0", text)} aria-hidden />
      <div className="min-w-0 wrap-anywhere">
        <span className="sr-only">{label}: </span>
        {finding.text}
        {opinion && (
          <span className="ml-2 rounded-full border px-2 py-0.5 text-xs whitespace-nowrap text-muted-foreground">
            AI opinion
          </span>
        )}
        {answer && (
          <div className="mt-1 text-muted-foreground">
            {!saysReason && answer.reason}
            {answer.evidence && (
              <q className="mt-1 block border-l-2 pl-3">{answer.evidence}</q>
            )}
          </div>
        )}
      </div>
    </li>
  )
}
