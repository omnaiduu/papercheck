import { useEffect, useMemo, useRef, useState } from "react"
import {
  useQueryClient,
  useQuery,
  useSuspenseQuery,
} from "@tanstack/react-query"
import { Link, createFileRoute, useRouter } from "@tanstack/react-router"
import type { RunDetail } from "@shared/types"
import { Page } from "@/components/page"
import { Button } from "@/components/ui/button"
import { useOwner } from "@/components/owner"
import { Answer, Findings } from "@/components/result/answer"
import { Items, itemTables } from "@/components/result/items"
import { PaperViewer } from "@/components/result/paper-viewer"
import { Review } from "@/components/result/review"
import { Deliveries, Steps } from "@/components/result/steps"
import { Values } from "@/components/result/values"
import {
  documentLabel,
  lookFor,
  pageOf,
  pagesOf,
  touchedValues,
  type ResultView,
} from "@/components/result/view"
import { verdicts } from "@/components/verdict"
import {
  refreshResults,
  runQuery,
  unfinished,
  workflowQuery,
} from "@/lib/queries"
import { samplesFor } from "@/lib/samples"

export const Route = createFileRoute("/runs/$id")({
  loader: async ({ context, params: { id } }) => {
    // oxlint-disable-next-line typescript/no-deprecated -- the new call would keep the data "static"
    const run = await context.queryClient.ensureQueryData(runQuery(id))
    const verdict = run.review?.verdict ?? run.verdict
    return {
      title: `${verdict ? verdicts[verdict].label : "Result"} · ${run.workflowName}`,
      crumbs: [
        { label: "Workflows", to: "/" },
        { label: run.workflowName, to: `/workflows/${run.workflowId}` },
        { label: "Result", to: `/runs/${id}` },
      ],
    }
  },
  head: ({ loaderData }) => ({
    meta: [{ title: `${loaderData?.title ?? "Result"} · Papercheck` }],
  }),
  component: RunPage,
})
/** A visitor should never end at an answer with nowhere to go. */
function Next({ run }: { run: RunDetail }) {
  const { owner } = useOwner()
  const { data: workflow } = useQuery(workflowQuery(run.workflowId))
  if (owner) return null
  const params = { id: run.workflowId }
  // Who made the workflow finds no samples on its first page, once it has results
  return (
    <nav aria-label="What next" className="flex flex-wrap gap-2.5">
      <Button asChild>
        {!workflow?.canEdit && samplesFor(run).length > 0 ? (
          <Link to="/workflows/$id" params={params}>
            Try another sample
          </Link>
        ) : (
          <Link to="/workflows/$id/check" params={params}>
            Send another paper
          </Link>
        )}
      </Button>
      <Button variant="outline" asChild>
        <Link to="/workflows/new">Write your own rule</Link>
      </Button>
    </nav>
  )
}

function RunPage() {
  const { id } = Route.useParams()
  return <Run key={id} id={id} />
}

function Run({ id }: { id: string }) {
  const client = useQueryClient()
  const router = useRouter()
  const { data: run } = useSuspenseQuery(runQuery(id))
  const running = unfinished(run)
  const wasRunning = useRef(running)
  useEffect(() => {
    // Lists, counts and the page title are out of date the moment a run ends.
    if (wasRunning.current && !running) {
      void refreshResults(client, run.workflowId)
      void router.invalidate()
    }
    wasRunning.current = running
  }, [running, client, router, run.workflowId])

  const [correcting, setCorrecting] = useState(false)
  const [corrections, setCorrections] = useState<Record<string, string>>({})
  const [linked, link] = useState<string[]>([])
  const [shown, setShown] = useState<string | null>(null)
  const [chosen, setChosen] = useState<string | null>(null)
  const paper = useRef<HTMLDivElement>(null)
  const touched = useMemo(() => touchedValues(run), [run])

  // The page opens on the value behind the answer.
  const look = shown ?? (chosen ? null : ([...touched.keys()][0] ?? null))
  const pages = pagesOf(run)
  const page =
    pages.find((p) => p.key === chosen) ??
    (look ? pageOf(run, look) : undefined) ??
    pages[0]
  const view: ResultView = {
    run,
    touched,
    linked,
    link,
    shown,
    show: (ref, scroll = true) => {
      setShown(ref)
      setChosen(null)
      if (scroll) paper.current?.scrollIntoView({ block: "nearest" })
    },
    editing: {
      on: correcting,
      corrections,
      set: (ref, value) =>
        setCorrections((old) => {
          const next = { ...old }
          if (value === null) delete next[ref]
          else next[ref] = value
          return next
        }),
    },
  }
  const review = run.canEdit && !running && (
    <Review
      run={run}
      editing={view.editing}
      setEditing={(on) => {
        setCorrecting(on)
        if (!on) setCorrections({})
      }}
    />
  )
  const tables = run.readings ? itemTables(run) : []
  return (
    <Page className="max-w-[1360px]">
      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-8 gap-y-6 lg:grid-cols-2 lg:grid-rows-[auto_1fr]">
        <Answer run={run} />
        {page && (
          <div
            ref={paper}
            className="scroll-my-18 lg:sticky lg:top-18 lg:row-span-2 lg:self-start"
          >
            <PaperViewer
              pages={pages}
              page={page}
              choose={(key) => {
                setChosen(key)
                setShown(null)
              }}
              labelOf={(p) => documentLabel(run, p.document)}
              look={look && lookFor(run, look)}
            />
          </div>
        )}
        <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-8 lg:col-start-1">
          {run.needsReview && review}
          <Findings view={view} />
          <Values view={view} />
          {tables.map((groups) => (
            <Items key={groups[0]!.table.name} view={view} groups={groups} />
          ))}
          <Deliveries run={run} />
          {!run.needsReview && review}
          {!running && <Next run={run} />}
          <Steps run={run} />
        </div>
      </div>
    </Page>
  )
}
