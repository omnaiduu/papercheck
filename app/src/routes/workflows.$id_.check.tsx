import { useState } from "react"
import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query"
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router"
import type { RunMode, Verdict } from "@shared/types"
import { useOwner } from "@/components/owner"
import { Page, PageHeader } from "@/components/page"
import { PaperPicker, usePapers } from "@/components/paper-picker"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { VerdictChoice } from "@/components/verdict-choice"
import { api } from "@/lib/api"
import { plural } from "@/lib/format"
import { loadSample, samplesFor, type Sample } from "@/lib/samples"
import { refreshResults, workflowQuery } from "@/lib/queries"

export const Route = createFileRoute("/workflows/$id_/check")({
  loader: async ({ context, params: { id } }) => {
    const { definition } = await context.queryClient.ensureQueryData(
      workflowQuery(id)
    )
    return {
      crumbs: [
        { label: "Workflows", to: "/" },
        { label: definition.name, to: `/workflows/${id}` },
        { label: "Check papers", to: `/workflows/${id}/check` },
      ],
    }
  },
  component: CheckPapers,
})

function CheckPapers() {
  const { id } = Route.useParams()
  const client = useQueryClient()
  const navigate = useNavigate()
  const { asOwner, report } = useOwner()
  const { data: workflow } = useSuspenseQuery(workflowQuery(id))
  const { definition, status } = workflow
  const live = status === "live"
  const papers = usePapers()
  const [mode, setMode] = useState<RunMode>(live ? "live" : "test")
  const [expected, setExpected] = useState<Verdict | null>(null)

  const start = useMutation({
    mutationFn: () =>
      api.startRun(
        id,
        papers.files(),
        mode,
        mode === "test" ? (expected ?? undefined) : undefined
      ),
    onSuccess: (run) => {
      void refreshResults(client, id)
      return navigate({ to: "/runs/$id", params: { id: run.id } })
    },
    onError: report,
  })
  const samples = samplesFor(definition)
  const trySample = useMutation({
    mutationFn: async (sample: Sample) => {
      await papers.replace(await loadSample(sample))
      setExpected(sample.expected)
    },
    onError: report,
  })
  const missing =
    papers.papers.length > 0 && papers.papers.every((p) => p.document !== null)
      ? definition.documents.filter(
          (d) => !papers.papers.some((p) => p.document === d.key)
        )
      : []

  return (
    <Page className="max-w-3xl">
      <PageHeader title="Check papers" description={definition.sentence} />
      <div className="mt-8 grid grid-cols-[minmax(0,1fr)] gap-8">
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
          {samples.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
              <span className="mr-1 text-muted-foreground">
                Try a sample paper:
              </span>
              {samples.map((s) => (
                <Button
                  key={s.name}
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={trySample.isPending || papers.working !== null}
                  onClick={() => trySample.mutate(s)}
                >
                  {s.name}
                </Button>
              ))}
            </div>
          )}
          {missing.length > 0 && (
            <p className="mt-3 text-sm text-unsure">
              No file is marked as{" "}
              {missing.map((d) => d.label.toLowerCase()).join(" or ")}, so the
              answer may be not sure.
            </p>
          )}
        </div>

        <div className="grid gap-5 border-t pt-6 sm:grid-cols-2 sm:gap-8">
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

        <div className="flex items-center gap-4">
          <Button
            size="lg"
            className="max-sm:flex-1"
            disabled={
              papers.papers.length === 0 ||
              papers.working !== null ||
              start.isPending
            }
            onClick={() => asOwner("send papers", () => start.mutate())}
          >
            {start.isPending && <Spinner />}
            {start.isPending
              ? "Sending"
              : papers.pageCount
                ? `Check ${plural(papers.pageCount, "page")}`
                : "Check papers"}
          </Button>
        </div>
      </div>
    </Page>
  )
}
