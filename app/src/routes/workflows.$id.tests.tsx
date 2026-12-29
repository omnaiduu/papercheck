import { useState } from "react"
import { useForm } from "@tanstack/react-form"
import {
  useMutation,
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
import { z } from "zod"
import type { DocumentKind, TestCase, Verdict } from "@shared/types"
import { useOwner } from "@/components/owner"
import { ErrorState, Panel, RowsSkeleton, Section } from "@/components/page"
import { PaperPicker, usePapers } from "@/components/paper-picker"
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { VerdictBadge } from "@/components/verdict"
import { VerdictChoice } from "@/components/verdict-choice"
import { api } from "@/lib/api"
import { ago, plural } from "@/lib/format"
import { testsQuery, unfinished, workflowQuery } from "@/lib/queries"
import { cn } from "@/lib/utils"

export const Route = createFileRoute("/workflows/$id/tests")({
  loader: ({ context, params }) =>
    void context.queryClient.prefetchQuery(testsQuery(params.id)),
  component: Tests,
})

export type Outcome = "right" | "wrong" | "stopped" | "running" | "never"
export function outcomeOf({
  lastRun,
  expected,
}: Pick<TestCase, "lastRun" | "expected">): Outcome {
  if (!lastRun) return "never"
  if (unfinished(lastRun)) return "running"
  if (lastRun.status === "failed") return "stopped"
  return lastRun.verdict === expected ? "right" : "wrong"
}
const looks = {
  right: { label: "Right", icon: CheckIcon, text: "text-pass" },
  wrong: { label: "Wrong", icon: XIcon, text: "text-problem" },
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
  const { asOwner, report } = useOwner()
  const { data: workflow } = useSuspenseQuery(workflowQuery(id))
  const { data: tests, error, refetch } = useQuery(testsQuery(id))
  const [adding, setAdding] = useState(false)
  const [deleting, setDeleting] = useState<TestCase | null>(null)
  const refresh = () => client.invalidateQueries({ queryKey: ["workflow", id] })

  const runAll = useMutation({
    mutationFn: () => api.runTests(id),
    onSuccess: refresh,
    onError: report,
  })
  const runOne = useMutation({
    mutationFn: (test: string) => api.runTest(test),
    onSuccess: refresh,
    onError: report,
  })
  const remove = useMutation({
    mutationFn: (test: string) => api.deleteTest(test),
    onSuccess: () => {
      toast("Test deleted.")
      return refresh()
    },
    onError: report,
  })

  const add = (
    <Button
      size="sm"
      variant="outline"
      onClick={() => asOwner("add a test", () => setAdding(true))}
    >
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
        description="Papers you already know the answer to. Run them after every change to the rule."
        action={
          tests &&
          tests.length > 0 && (
            <div className="flex shrink-0 gap-2">
              {add}
              <Button
                size="sm"
                disabled={running || runAll.isPending}
                onClick={() => asOwner("run the tests", () => runAll.mutate())}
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
          <ErrorState error={error} retry={() => void refetch()} />
        ) : !tests ? (
          <RowsSkeleton rows={4} />
        ) : tests.length === 0 ? (
          <Panel>
            <Empty className="py-14">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <FlaskConicalIcon />
                </EmptyMedia>
                <EmptyTitle>No tests yet</EmptyTitle>
                <EmptyDescription>
                  Save a few papers with the right answer: one good, one with a
                  mistake, one hard to read.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>{add}</EmptyContent>
            </Empty>
          </Panel>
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
                  <dl className="order-3 col-span-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground md:order-none md:col-span-1">
                    <div className="flex items-center gap-2">
                      <dt>Right answer</dt>
                      <dd>
                        <VerdictBadge verdict={test.expected} />
                      </dd>
                    </div>
                    {outcome === "wrong" && test.lastRun?.verdict && (
                      <div className="flex items-center gap-2">
                        <dt>Got</dt>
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
                  <div className="order-4 col-span-2 flex justify-end gap-1 md:order-none md:col-span-1">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Run ${test.name}`}
                      disabled={
                        outcome === "running" ||
                        (runOne.isPending && runOne.variables === test.id)
                      }
                      onClick={() =>
                        asOwner("run a test", () => runOne.mutate(test.id))
                      }
                    >
                      <PlayIcon />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Delete ${test.name}`}
                      onClick={() =>
                        asOwner("delete a test", () => setDeleting(test))
                      }
                    >
                      <Trash2Icon />
                    </Button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </Section>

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
              onClick={() => deleting && remove.mutate(deleting.id)}
            >
              Delete test
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

function AddTest({
  id,
  documents,
  done,
}: {
  id: string
  documents: DocumentKind[]
  done: () => void
}) {
  const { report } = useOwner()
  const papers = usePapers()
  const [noPapers, setNoPapers] = useState(false)
  const form = useForm({
    defaultValues: { name: "", expected: null as Verdict | null },
    validators: {
      onSubmit: z.object({
        name: z.string().trim().min(1, "Give the test a name."),
        expected: z
          .enum(["pass", "problem", "not_sure"], "Choose the right answer.")
          .nullable()
          .refine((v) => v !== null, "Choose the right answer."),
      }),
    },
    onSubmitInvalid: () => setNoPapers(papers.papers.length === 0),
    onSubmit: async ({ value }) => {
      setNoPapers(papers.papers.length === 0)
      if (papers.papers.length === 0) return
      try {
        await api.addTest(
          id,
          value.name.trim(),
          value.expected!,
          papers.files()
        )
        toast.success("Test saved.")
        done()
      } catch (error) {
        report(error as Error)
      }
    },
  })
  return (
    <form
      className="grid grid-cols-[minmax(0,1fr)] gap-5"
      onSubmit={(e) => {
        e.preventDefault()
        void form.handleSubmit()
      }}
    >
      <DialogHeader>
        <DialogTitle>Add a test</DialogTitle>
        <DialogDescription>
          Choose papers you have checked by hand, and say what the right answer
          is.
        </DialogDescription>
      </DialogHeader>
      <form.Field name="name">
        {(field) => (
          <Field data-invalid={field.state.meta.errors.length > 0}>
            <FieldLabel htmlFor="test-name">Name</FieldLabel>
            <Input
              id="test-name"
              placeholder="Form with one missing signature"
              aria-invalid={field.state.meta.errors.length > 0}
              value={field.state.value}
              onChange={(e) => field.handleChange(e.target.value)}
            />
            <FieldError errors={field.state.meta.errors} />
          </Field>
        )}
      </form.Field>
      <div>
        <PaperPicker state={papers} documents={documents} />
        {noPapers && papers.papers.length === 0 && (
          <FieldError className="mt-2">Add at least one paper.</FieldError>
        )}
      </div>
      <form.Field name="expected">
        {(field) => (
          <Field data-invalid={field.state.meta.errors.length > 0}>
            <FieldLabel id="test-expected">Right answer</FieldLabel>
            <VerdictChoice
              labelledBy="test-expected"
              value={field.state.value}
              onChange={field.handleChange}
            />
            <FieldError errors={field.state.meta.errors} />
          </Field>
        )}
      </form.Field>
      <DialogFooter>
        <form.Subscribe selector={(s) => s.isSubmitting}>
          {(busy) => (
            <Button type="submit" disabled={busy || papers.working !== null}>
              {busy && <Spinner />}Save test
            </Button>
          )}
        </form.Subscribe>
      </DialogFooter>
    </form>
  )
}
