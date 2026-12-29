import { useInfiniteQuery } from "@tanstack/react-query"
import { Link, createFileRoute } from "@tanstack/react-router"
import { ListFilterIcon } from "lucide-react"
import { z } from "zod"
import { ErrorState, Panel, RowsSkeleton } from "@/components/page"
import { RunList } from "@/components/run-list"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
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
import { runsQuery } from "@/lib/queries"

const show = ["review", ...verdictList] as const
export const Route = createFileRoute("/workflows/$id/runs")({
  validateSearch: z.object({
    show: z.enum(show).optional().catch(undefined),
    mode: z.enum(["live", "test"]).optional().catch(undefined),
  }),
  loaderDeps: ({ search }) => search,
  loader: ({ context, params, deps }) =>
    void context.queryClient.prefetchInfiniteQuery(
      runsQuery(params.id, filters(deps))
    ),
  component: Runs,
})
const filters = (s: {
  show?: (typeof show)[number]
  mode?: "live" | "test"
}): RunFilters => ({
  ...(s.mode ? { mode: s.mode } : {}),
  ...(s.show === "review"
    ? { review: true }
    : s.show
      ? { verdict: s.show }
      : {}),
})

function Runs() {
  const { id } = Route.useParams()
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const query = useInfiniteQuery(runsQuery(id, filters(search)))
  const runs = query.data?.pages.flat()
  const filtered = Boolean(search.show ?? search.mode)
  const pick = (key: "show" | "mode") => (value: string) =>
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
            <SelectItem value="all">Every answer</SelectItem>
            {verdictList.map((v) => (
              <SelectItem key={v} value={v}>
                {verdicts[v].label}
              </SelectItem>
            ))}
            <SelectItem value="review">Waiting for review</SelectItem>
          </SelectContent>
        </Select>
        <Select value={search.mode ?? "all"} onValueChange={pick("mode")}>
          <SelectTrigger aria-label="Kind of run" className="w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper">
            <SelectItem value="all">Live and test</SelectItem>
            <SelectItem value="live">Live only</SelectItem>
            <SelectItem value="test">Test only</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {query.error && !runs ? (
        <ErrorState error={query.error} retry={() => void query.refetch()} />
      ) : !runs ? (
        <RowsSkeleton rows={7} />
      ) : runs.length === 0 ? (
        <Panel>
          <Empty className="py-14">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <ListFilterIcon />
              </EmptyMedia>
              <EmptyTitle>
                {filtered ? "No runs match" : "No runs yet"}
              </EmptyTitle>
              <EmptyDescription>
                {filtered
                  ? "Try a wider choice."
                  : "Every set of papers you send appears here with its answer."}
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              {filtered ? (
                <Button
                  variant="outline"
                  onClick={() => void navigate({ search: {} })}
                >
                  Show all runs
                </Button>
              ) : (
                <Button asChild>
                  <Link to="/workflows/$id/check" params={{ id }}>
                    Check papers
                  </Link>
                </Button>
              )}
            </EmptyContent>
          </Empty>
        </Panel>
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
              {query.isFetchingNextPage && <Spinner />}Show older runs
            </Button>
          )}
        </>
      )}
    </div>
  )
}
