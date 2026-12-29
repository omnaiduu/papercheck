import { useRef, useState } from "react"
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query"
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router"
import { PauseIcon } from "lucide-react"
import type { RunMode, Verdict, Workflow } from "@shared/types"
import { useOwner } from "@/components/owner"
import { Nothing, Page, PageHeader, Section } from "@/components/page"
import { PaperPicker, usePapers } from "@/components/paper-picker"
import { Samples } from "@/components/samples"
import { ApiWay, EmailWay, useEmailWatch } from "@/components/send-ways"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { VerdictChoice } from "@/components/verdict-choice"
import { useAction } from "@/hooks/use-action"
import { api } from "@/lib/api"
import { plural } from "@/lib/format"
import { refreshResults, workflowQuery } from "@/lib/queries"
import { canTry, canUse } from "@/lib/samples"

export const Route = createFileRoute("/workflows/$id_/check")({
  loader: async ({ context, params: { id } }) => {
    // oxlint-disable-next-line typescript/no-deprecated -- the new call would keep the data "static"
    const { definition } = await context.queryClient.ensureQueryData(
      workflowQuery(id)
    )
    return {
      name: definition.name,
      crumbs: [
        { label: "Workflows", to: "/" },
        { label: definition.name, to: `/workflows/${id}` },
        { label: "Check papers", to: `/workflows/${id}/check` },
      ],
    }
  },
  head: ({ loaderData }) => ({
    meta: [{ title: `Check papers · ${loaderData?.name} · Papercheck` }],
  }),
  component: CheckPage,
})

function CheckPage() {
  const { id } = Route.useParams()
  const { owner } = useOwner()
  const { data: workflow } = useSuspenseQuery(workflowQuery(id))
  useEmailWatch(workflow)
  if (!canUse(workflow))
    return (
      <Page className="max-w-3xl">
        <Nothing
          isPage
          icon={PauseIcon}
          title="Not taking papers right now"
          text="The person who made this workflow has turned it off."
        >
          <Button variant="outline" asChild>
            <Link to="/">All workflows</Link>
          </Button>
        </Nothing>
      </Page>
    )
  return (
    <Page className="max-w-3xl">
      <PageHeader
        title="Check papers"
        description={workflow.definition.sentence}
      />
      <div className="mt-8 grid grid-cols-[minmax(0,1fr)] gap-10">
        {canTry(workflow) && !owner && <SampleSection workflow={workflow} />}
        <Section
          title={
            canTry(workflow) && !owner ? "Or send your own" : "Your papers"
          }
        >
          <CheckPapers key={id} workflow={workflow} />
        </Section>
        {canTry(workflow) && owner && <SampleSection workflow={workflow} />}
        {!owner && workflow.status === "live" && (
          <>
            {workflow.emailOn && (
              <Section
                title="Send papers by email"
                description="Attach PDFs or photos. The address is yours alone and works for 24 hours."
              >
                <EmailWay workflow={workflow} />
              </Section>
            )}
            <Section
              title="Send papers from another program"
              description="It waits for the answer, up to 90 seconds. The key is yours alone and works for 24 hours."
            >
              <ApiWay workflow={workflow} />
            </Section>
          </>
        )}
      </div>
    </Page>
  )
}
const SampleSection = ({ workflow }: { workflow: Workflow }) => (
  <Section
    title="Try a sample paper"
    description="Checked straight away, as a test. Nothing is sent."
  >
    <Samples workflow={workflow} />
  </Section>
)

/** Your own papers: drop them, say what kind of run it is, send them. */
function CheckPapers({ workflow }: { workflow: Workflow }) {
  const { id, definition, status } = workflow
  const client = useQueryClient()
  const navigate = useNavigate()
  const { owner } = useOwner()
  const live = status === "live"
  /** What visitors send to a workflow of the owner is always a test. */
  const onlyTest = !owner && workflow.madeBy === "owner"
  const papers = usePapers()
  const [mode, setMode] = useState<RunMode>(live && !onlyTest ? "live" : "test")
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
        <p className="mb-3 text-sm text-muted-foreground">
          {definition.documents.length === 1
            ? "This rule reads one kind of paper: "
            : "Send one set together: "}
          <span className="text-foreground">
            {definition.documents
              .map((d) => d.label.toLowerCase())
              .join(" and ")}
          </span>
          .
        </p>
        <PaperPicker state={papers} documents={definition.documents} />
        {missing.length > 0 && (
          <p className="mt-3 text-sm text-unsure">
            No file is marked as{" "}
            {missing.map((d) => d.label.toLowerCase()).join(" or ")}, so the
            answer may be not sure.
          </p>
        )}
      </div>

      <div className="grid gap-5 sm:grid-cols-2 sm:gap-8">
        <div hidden={onlyTest}>
          <p id="mode" className="mb-2 text-sm font-medium">
            Kind of run
          </p>
          <ToggleGroup
            type="single"
            variant="outline"
            aria-labelledby="mode"
            value={mode}
            onValueChange={(v) => v && setMode(v as RunMode)}
            className="w-full"
          >
            <ToggleGroupItem value="live" disabled={!live} className="flex-1">
              Live
            </ToggleGroupItem>
            <ToggleGroupItem value="test" className="flex-1">
              Test
            </ToggleGroupItem>
          </ToggleGroup>
          <p className="mt-2 text-sm/6 text-muted-foreground">
            {mode === "live"
              ? definition.actions.length
                ? "Counts in the results and sends the actions you set up."
                : "Counts in the results."
              : "Sends nothing and stays out of the live results."}
            {!live && (
              <>
                {" "}
                This workflow is {status === "draft"
                  ? "a draft"
                  : "paused"}.{" "}
                <Link
                  to="/workflows/$id"
                  params={{ id }}
                  className="text-foreground underline underline-offset-4"
                >
                  Turn it on
                </Link>{" "}
                for live runs.
              </>
            )}
          </p>
        </div>
        {mode === "test" && (
          <div className="enter">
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
