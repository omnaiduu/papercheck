import { useEffect, useRef, useState } from "react"
import {
  noop,
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query"
import { Link, createFileRoute } from "@tanstack/react-router"
import {
  CheckIcon,
  CircleDashedIcon,
  FlaskConicalIcon,
  LoaderIcon,
  PlayIcon,
  PlusIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react"
import { toast } from "sonner"
import type { TestCase } from "@shared/types"
import {
  LoadError,
  Nothing,
  Panel,
  RowsSkeleton,
  Section,
} from "@/components/page"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent } from "@/components/ui/dialog"
import { Spinner } from "@/components/ui/spinner"
import { VerdictBadge } from "@/components/verdict"
import { TestRounds } from "@/components/test-rounds"
import { useAction } from "@/hooks/use-action"
import { api } from "@/lib/api"
import { ago, plural } from "@/lib/format"
import {
  analyticsQuery,
  refreshWorkflow,
  testsQuery,
  unfinished,
  workflowQuery,
} from "@/lib/queries"
import { cn } from "@/lib/utils"
import { tabTitle } from "@/lib/title"
import { AddTest } from "@/components/add-test"

export const Route = createFileRoute("/workflows/$id/tests")({
  loader: ({ context: { queryClient }, params: { id } }) => {
    void queryClient.query(testsQuery(id)).catch(noop)
    void queryClient.query(analyticsQuery(id, 30)).catch(noop)
  },
  head: ({ matches }) => tabTitle("Tests", matches),
  component: Tests,
})

type Outcome = "right" | "wrong" | "answered" | "stopped" | "running" | "never"
export function outcomeOf({
  lastRun,
  expected,
}: Pick<TestCase, "lastRun" | "expected">): Outcome {
  if (!lastRun) return "never"
  if (unfinished(lastRun)) return "running"
  if (lastRun.status === "failed") return "stopped"
  // Nobody said what is right, so it is neither right nor wrong
  if (expected === null) return "answered"
  return lastRun.verdict === expected ? "right" : "wrong"
}
const looks = {
  right: { label: "Right", icon: CheckIcon, text: "text-pass" },
  wrong: { label: "Wrong", icon: XIcon, text: "text-problem" },
  answered: {
    label: "Answered",
    icon: CheckIcon,
    text: "text-muted-foreground",
  },
  stopped: { label: "Stopped", icon: XIcon, text: "text-muted-foreground" },
  running: {
    label: "Running",
    icon: LoaderIcon,
    text: "text-muted-foreground",
  },
  never: {
    label: "Not run",
    icon: CircleDashedIcon,
    text: "text-muted-foreground",
  },
} as const

function Tests() {
  const { id } = Route.useParams()
  const client = useQueryClient()
  const { data: workflow } = useSuspenseQuery(workflowQuery(id))
  const { canEdit } = workflow
  const { data: tests, error, refetch } = useQuery(testsQuery(id))
  const { data: analytics } = useQuery(analyticsQuery(id, 30))
  const [adding, setAdding] = useState(false)
  const [deleting, setDeleting] = useState<TestCase | null>(null)
  const refresh = () => refreshWorkflow(client, id)

  const runAll = useAction({
    mutationFn: () => api.runTests(id),
    onSuccess: refresh,
  })
  const runOne = useAction({
    mutationFn: (test: string) => api.runTest(test),
    onSuccess: refresh,
  })
  const remove = useAction({
    mutationFn: (test: string) => api.deleteTest(test),
    onSuccess: () => {
      toast("Test deleted.")
      return refresh()
    },
  })

  const add = (
    <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
      <PlusIcon data-icon="inline-start" />
      Add a test
    </Button>
  )
  const outcomes = tests?.map(outcomeOf) ?? []
  const right = outcomes.filter((o) => o === "right").length
  const ran = outcomes.filter(
    (o) => o === "right" || o === "wrong" || o === "stopped"
  ).length
  const running = outcomes.includes("running")
  const wasRunning = useRef(running)
  useEffect(() => {
    // The round counts from the moment that its last test ends.
    if (wasRunning.current && !running) void refreshWorkflow(client, id)
    wasRunning.current = running
  }, [running, client, id])

  return (
    <>
      <Section
        title={
          !tests?.length
            ? "Tests"
            : running
              ? "Running the tests"
              : ran
                ? `${right} of ${ran} right`
                : `${plural(tests.length, "test")}, not run yet`
        }
        description={
          canEdit
            ? "Papers you already know the answer to. Run them after every change to the rule."
            : "Papers where we know the right answer. They show how often the app is right."
        }
        action={
          canEdit &&
          tests &&
          tests.length > 0 && (
            <div className="flex shrink-0 gap-2">
              {add}
              <Button
                size="sm"
                disabled={running || runAll.isPending}
                onClick={() => void runAll.run()}
              >
                {running || runAll.isPending ? (
                  <Spinner />
                ) : (
                  <PlayIcon data-icon="inline-start" />
                )}
                Run all
              </Button>
            </div>
          )
        }
      >
        {error && !tests ? (
          <LoadError error={error} retry={() => void refetch()} />
        ) : !tests ? (
          <RowsSkeleton rows={4} />
        ) : tests.length === 0 ? (
          <Nothing
            icon={FlaskConicalIcon}
            title="No tests yet"
            text={
              canEdit
                ? "Save a few papers with the right answer: one good, one with a mistake, one hard to read."
                : "Only the person who made this workflow can add test papers."
            }
          >
            {canEdit && add}
          </Nothing>
        ) : (
          <ul className="divide-y rounded-xl border bg-card">
            {tests.map((test) => {
              const outcome = outcomeOf(test)
              const look = looks[outcome]
              return (
                <li
                  key={test.id}
                  className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-3 px-4 py-3.5 md:grid-cols-[minmax(0,1fr)_17rem_6.5rem_auto]"
                >
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-medium">
                      {test.name}
                    </h3>
                    <p className="truncate text-xs text-muted-foreground">
                      {test.files.map((f) => f.name).join(", ")}
                    </p>
                  </div>
                  <dl className="order-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground md:order-none">
                    {test.expected && (
                      <div className="flex items-center gap-2">
                        <dt>Right answer</dt>
                        <dd>
                          <VerdictBadge verdict={test.expected} />
                        </dd>
                      </div>
                    )}
                    {(outcome === "wrong" || outcome === "answered") &&
                      test.lastRun?.verdict && (
                        <div className="flex items-center gap-2">
                          <dt>{outcome === "wrong" ? "Got" : "Answer"}</dt>
                          <dd>
                            <VerdictBadge verdict={test.lastRun.verdict} />
                          </dd>
                        </div>
                      )}
                  </dl>
                  <div className="text-right text-sm md:text-left">
                    <span
                      className={cn(
                        "inline-flex items-center gap-1.5 font-medium",
                        look.text
                      )}
                    >
                      <look.icon
                        className={cn(
                          "size-4",
                          outcome === "running" && "animate-spin"
                        )}
                        aria-hidden
                      />
                      {look.label}
                    </span>
                    {test.lastRun && outcome !== "running" && (
                      <Link
                        to="/runs/$id"
                        params={{ id: test.lastRun.id }}
                        className="block text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                      >
                        {ago(test.lastRun.createdAt)}
                      </Link>
                    )}
                  </div>
                  {canEdit && (
                    <div className="order-4 flex justify-end gap-1 md:order-none">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Run ${test.name}`}
                        disabled={outcome === "running" || runOne.isPending}
                        onClick={() => void runOne.run(test.id)}
                      >
                        <PlayIcon />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Delete ${test.name}`}
                        onClick={() => setDeleting(test)}
                      >
                        <Trash2Icon />
                      </Button>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </Section>
      {analytics && analytics.testRounds.length > 0 && (
        <Panel className="mt-6 p-4 sm:p-6">
          <TestRounds rounds={analytics.testRounds} chartClassName="h-48" />
        </Panel>
      )}

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-xl">
          <AddTest
            id={id}
            documents={workflow.definition.documents}
            done={() => {
              setAdding(false)
              void refresh()
            }}
          />
        </DialogContent>
      </Dialog>
      <AlertDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this test?</AlertDialogTitle>
            <AlertDialogDescription>
              "{deleting?.name}" and its papers will be removed.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => deleting && void remove.run(deleting.id)}
            >
              Delete test
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
