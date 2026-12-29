import { useRef, useState } from "react"
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query"
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router"
import { PauseIcon } from "lucide-react"
import { list, lower } from "@shared/derive"
import type { Verdict, Workflow } from "@shared/types"
import { useOwner } from "@/components/owner"
import { Nothing, SettingRow } from "@/components/page"
import { PaperPicker, usePapers } from "@/components/paper-picker"
import { Samples } from "@/components/samples"
import { ApiWay, EmailWay } from "@/components/send-ways"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Spinner } from "@/components/ui/spinner"
import { VerdictChoice } from "@/components/verdict-choice"
import { useAction } from "@/hooks/use-action"
import { api } from "@/lib/api"
import { plural } from "@/lib/format"
import { refreshResults, workflowQuery } from "@/lib/queries"
import {
  canTry,
  canUse,
  loadPaper,
  loosePapers,
  samplesFor,
} from "@/lib/samples"
import { tabTitle } from "@/lib/title"

export const Route = createFileRoute("/workflows/$id/check")({
  head: ({ matches }) => tabTitle("Send papers", matches),
  component: SendPapers,
})

function SendPapers() {
  const { id } = Route.useParams()
  const { owner } = useOwner()
  const { data: workflow } = useSuspenseQuery(workflowQuery(id))
  if (!canUse(workflow))
    return (
      <Nothing
        icon={PauseIcon}
        title="Not taking papers right now"
        text="The person who made this workflow has turned it off."
      >
        <Button variant="outline" asChild>
          <Link to="/">All workflows</Link>
        </Button>
      </Nothing>
    )
  const { documents } = workflow.definition
  const kinds = list(documents.map((d) => lower(d.label)))
  const mail = owner && workflow.madeBy === "owner"
  return (
    <div className="divide-y">
      <SettingRow
        title="Upload"
        text={
          documents.length === 1
            ? `This rule reads one kind of paper: ${kinds}.`
            : `Send one set together: ${kinds}.`
        }
      >
        <CheckPapers key={id} workflow={workflow} />
      </SettingRow>
      {(owner || workflow.emailOn) && (
        <SettingRow
          title="Email"
          text={
            mail ? (
              <>
                Attach PDFs or photos. The answer comes back as a reply. Only{" "}
                <Link
                  to="/settings"
                  className="text-foreground underline underline-offset-4"
                >
                  approved senders
                </Link>{" "}
                are accepted.
              </>
            ) : (
              "Attach a PDF or a photo and send it to an address of your own. It works for 24 hours."
            )
          }
        >
          <EmailWay workflow={workflow} />
        </SettingRow>
      )}
      <SettingRow
        title="API"
        text={`Send papers from your own program. The answer comes back in the same call. It waits up to 90 seconds.${owner ? "" : " Your key works for 24 hours."}`}
      >
        <ApiWay workflow={workflow} />
      </SettingRow>
      {owner && canTry(workflow) && (
        <SettingRow
          title="Samples"
          text="Checked straight away, as a test. Nothing is sent."
        >
          <Samples workflow={workflow} />
        </SettingRow>
      )}
    </div>
  )
}

/** Your own papers: drop them and send them. */
function CheckPapers({ workflow }: { workflow: Workflow }) {
  const { id, definition, status } = workflow
  const client = useQueryClient()
  const navigate = useNavigate()
  const { owner } = useOwner()
  const live = status === "live"
  /** What visitors send to a workflow of the owner is always a test. They are not asked about it. */
  const onlyTest = !owner && workflow.madeBy === "owner"
  const papers = usePapers()
  const [asTest, setAsTest] = useState(false)
  const mode = !live || onlyTest || asTest ? "test" : "live"
  const [expected, setExpected] = useState<Verdict | null>(null)

  const sent = useRef<{ what: unknown[]; key: string } | null>(null)
  /** One key for one set of papers and options, so that sending it again after an error cannot start a second run. */
  const keyFor = (what: unknown[]) => {
    if (sent.current?.what.some((x, i) => x !== what[i]) ?? true)
      sent.current = { what, key: crypto.randomUUID() }
    return sent.current!.key
  }
  const start = useAction({
    mutationFn: () => {
      const answer = mode === "test" ? expected : null
      return api.startRun(
        id,
        papers.files,
        mode,
        answer,
        keyFor([papers.papers, mode, answer])
      )
    },
    onSuccess: (run) => {
      void refreshResults(client, id)
      return navigate({ to: "/runs/$id", params: { id: run.id } })
    },
  })
  const missing =
    papers.papers.length > 0 && papers.papers.every((p) => p.document !== null)
      ? definition.documents.filter(
          (d) => !papers.papers.some((p) => p.document === d.key)
        )
      : []

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-7">
      <div>
        <PaperPicker state={papers} documents={definition.documents} />
        {papers.papers.length === 0 && !owner && (
          <NoPaper workflow={workflow} add={papers.add} />
        )}
        {missing.length > 0 && (
          <p className="mt-3 text-sm text-unsure">
            No file is marked as{" "}
            {missing.map((d) => d.label.toLowerCase()).join(" or ")}, so the
            answer may be not sure.
          </p>
        )}
      </div>

      {!live && (
        <p className="text-sm/6 text-muted-foreground">
          This workflow is not on, so this is only a test.
        </p>
      )}
      {owner && (
        <div className="grid gap-4">
          {live && (
            <label className="flex items-start gap-2.5 text-sm/6">
              <Checkbox
                className="mt-1"
                checked={asTest}
                onCheckedChange={(on) => setAsTest(on === true)}
              />
              This is only a test. Do not count it and do not send anything.
            </label>
          )}
          {mode === "test" && (
            <div className="max-w-sm enter">
              <p id="expected" className="mb-2 text-sm font-medium">
                Right answer{" "}
                <span className="font-normal text-muted-foreground">
                  (optional)
                </span>
              </p>
              <VerdictChoice
                labelledBy="expected"
                value={expected}
                onChange={setExpected}
                optional
              />
              <p className="mt-2 text-sm/6 text-muted-foreground">
                If you know it, we compare it with the result.
              </p>
            </div>
          )}
        </div>
      )}

      <Button
        size="lg"
        className="w-full sm:w-fit"
        disabled={
          papers.papers.length === 0 ||
          papers.working !== null ||
          papers.blocked !== null ||
          start.isPending
        }
        onClick={() => void start.run()}
      >
        {start.isPending && <Spinner />}
        {start.isPending
          ? "Sending"
          : papers.pageCount
            ? `Check ${plural(papers.pageCount, "page")}`
            : "Check papers"}
      </Button>
    </div>
  )
}

/** For a visitor who came without a paper: the samples of this rule, or some papers to try a new rule with. */
function NoPaper({
  workflow,
  add,
}: {
  workflow: Workflow
  add: ReturnType<typeof usePapers>["add"]
}) {
  const take = useAction({
    mutationFn: async (file: string) =>
      add([{ file: await loadPaper(file), document: null }]),
  })
  if (samplesFor(workflow).length > 0)
    return (
      <p className="mt-3 text-sm text-muted-foreground">
        No paper at hand?{" "}
        <Link
          to="/workflows/$id"
          params={{ id: workflow.id }}
          className="text-foreground underline underline-offset-4"
        >
          Try a sample
        </Link>
      </p>
    )
  return (
    <div className="mt-4">
      <p className="text-sm text-muted-foreground">
        No paper at hand? Add one of ours.
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        {loosePapers.map(({ label, file }) => (
          <Button
            key={file}
            type="button"
            variant="outline"
            size="sm"
            disabled={take.isPending}
            onClick={() => void take.run(file)}
          >
            {label}
          </Button>
        ))}
      </div>
    </div>
  )
}
