import { useRef, useState } from "react"
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query"
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router"
import type { RunMode, Verdict, Workflow } from "@shared/types"
import { useOwner } from "@/components/owner"
import { OwnerOnly, Page, PageHeader, Section } from "@/components/page"
import { PaperPicker, usePapers } from "@/components/paper-picker"
import { Samples } from "@/components/samples"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { VerdictChoice } from "@/components/verdict-choice"
import { useAction } from "@/hooks/use-action"
import { api } from "@/lib/api"
import { plural } from "@/lib/format"
import { refreshResults, workflowQuery } from "@/lib/queries"
import { canTry } from "@/lib/samples"

export const Route = createFileRoute("/workflows/$id_/check")({
  loader: async ({ context, params: { id } }) => {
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
  const samples = canTry(workflow, owner)
  return (
    <Page className="max-w-3xl">
      <PageHeader
        title={owner ? "Check papers" : "Try a sample paper"}
        description={workflow.definition.sentence}
      />
      <div className="mt-8 grid grid-cols-[minmax(0,1fr)] gap-10">
        {owner && <CheckPapers key={id} workflow={workflow} />}
        {samples ? (
          <Section
            title={owner ? "Or try a sample paper" : "Sample papers"}
            description="Checked straight away, as a test. Nothing is sent."
            className={owner ? "border-t pt-8" : undefined}
          >
            <Samples workflow={workflow} />
          </Section>
        ) : (
          !owner && <OwnerOnly />
        )}
      </div>
    </Page>
  )
}

/** Your own papers: drop them, say what kind of run it is, send them. */
function CheckPapers({ workflow }: { workflow: Workflow }) {
  const { id, definition, status } = workflow
  const client = useQueryClient()
  const navigate = useNavigate()
  const live = status === "live"
  const papers = usePapers()
  const [mode, setMode] = useState<RunMode>(live ? "live" : "test")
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
        <div>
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
