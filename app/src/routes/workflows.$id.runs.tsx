import { noop, useInfiniteQuery, useSuspenseQuery } from "@tanstack/react-query"
import { Link, createFileRoute } from "@tanstack/react-router"
import { FileUpIcon, ListFilterIcon } from "lucide-react"
import { z } from "zod"
import { useOwner } from "@/components/owner"
import { LoadError, Nothing, RowsSkeleton } from "@/components/page"
import { RunList } from "@/components/run-list"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { verdictList, verdicts } from "@/components/verdict"
import type { RunFilters } from "@/lib/api"
import { runsQuery, workflowQuery } from "@/lib/queries"
import { tabTitle } from "@/lib/title"

const show = ["review", ...verdictList] as const
const from = ["visitors"] as const
export const Route = createFileRoute("/workflows/$id/runs")({
  validateSearch: z.object({
    show: z.enum(show).optional().catch(undefined),
    mode: z.enum(["live", "test"]).optional().catch(undefined),
    from: z.enum(from).optional().catch(undefined),
  }),
  loaderDeps: ({ search }) => search,
  loader: ({ context, params, deps }) =>
    void context.queryClient
      .infiniteQuery(runsQuery(params.id, filters(deps)))
      .catch(noop),
  head: ({ matches }) => tabTitle("Results", matches),
  component: Runs,
})
const filters = (s: {
  show?: (typeof show)[number]
  mode?: "live" | "test"
  from?: (typeof from)[number]
}): RunFilters => ({
  ...(s.mode ? { mode: s.mode } : {}),
  ...(s.from ? { guests: true } : {}),
  ...(s.show === "review"
    ? { review: true }
    : s.show
      ? { verdict: s.show }
      : {}),
})

function Runs() {
  const { id } = Route.useParams()
  const { owner } = useOwner()
  const { data: workflow } = useSuspenseQuery(workflowQuery(id))
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const query = useInfiniteQuery(runsQuery(id, filters(search)))
  const runs = query.data?.pages.flat()
  const filtered = Boolean(search.show ?? search.mode ?? search.from)
  const pick = (key: "show" | "mode" | "from") => (value: string) =>
    void navigate({
      search: { ...search, [key]: value === "all" ? undefined : value },
      replace: true,
    })
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div className="flex flex-wrap gap-2">
        <Select value={search.show ?? "all"} onValueChange={pick("show")}>
          <SelectTrigger aria-label="Answer" className="w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper">
            <SelectItem value="all">All answers</SelectItem>
            {verdictList.map((v) => (
              <SelectItem key={v} value={v}>
                {verdicts[v].label}
              </SelectItem>
            ))}
            {workflow.canEdit && (
              <SelectItem value="review">Waiting for review</SelectItem>
            )}
          </SelectContent>
        </Select>
        {owner && (
          <Select value={search.mode ?? "all"} onValueChange={pick("mode")}>
            <SelectTrigger aria-label="Real or test" className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              <SelectItem value="all">Real and test</SelectItem>
              <SelectItem value="live">Real only</SelectItem>
              <SelectItem value="test">Test only</SelectItem>
            </SelectContent>
          </Select>
        )}
        {owner && workflow.madeBy === "owner" && (
          <Select value={search.from ?? "all"} onValueChange={pick("from")}>
            <SelectTrigger aria-label="Who sent them" className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              <SelectItem value="all">Without visitors</SelectItem>
              <SelectItem value="visitors">Sent by visitors</SelectItem>
            </SelectContent>
          </Select>
        )}
      </div>
      {query.error && !runs ? (
        <LoadError error={query.error} retry={() => void query.refetch()} />
      ) : !runs ? (
        <RowsSkeleton rows={7} />
      ) : runs.length === 0 ? (
        <Nothing
          icon={filtered ? ListFilterIcon : FileUpIcon}
          title={filtered ? "No results match" : "No results yet"}
          text={
            filtered
              ? "Try a wider choice."
              : "Every set of papers you send shows up here with its answer."
          }
        >
          {filtered ? (
            <Button
              variant="outline"
              onClick={() => void navigate({ search: {} })}
            >
              Show all results
            </Button>
          ) : (
            <Button variant="outline" asChild>
              <Link to="/workflows/$id/check" params={{ id }}>
                Send papers
              </Link>
            </Button>
          )}
        </Nothing>
      ) : (
        <>
          <RunList runs={runs} />
          {query.hasNextPage && (
            <Button
              variant="outline"
              className="justify-self-center"
              disabled={query.isFetchingNextPage}
              onClick={() => void query.fetchNextPage()}
            >
              {query.isFetchingNextPage && <Spinner />}Show older results
            </Button>
          )}
        </>
      )}
    </div>
  )
}
