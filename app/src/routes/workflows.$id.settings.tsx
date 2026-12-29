import { useState } from "react"
import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query"
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router"
import { toast } from "sonner"
import { ActionRow } from "@/components/actions-editor"
import { useOwner } from "@/components/owner"
import { SettingRow as Row } from "@/components/page"
import { CopyButton } from "@/components/understood"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { api } from "@/lib/api"
import { workflowQuery, workflowsQuery } from "@/lib/queries"
import { useSetStatus } from "./workflows.$id"

export const Route = createFileRoute("/workflows/$id/settings")({
  component: Settings,
})

const Code = ({ children }: { children: string }) => (
  <pre
    tabIndex={0}
    className="overflow-x-auto rounded-lg border bg-card p-3.5 font-mono text-xs/5"
  >
    {children}
  </pre>
)

function Settings() {
  const { id } = Route.useParams()
  const client = useQueryClient()
  const navigate = useNavigate()
  const { owner, asOwner, signIn, report } = useOwner()
  const { data: workflow } = useSuspenseQuery(workflowQuery(id))
  const { status, definition, emailAddress } = workflow
  const setStatus = useSetStatus(id)
  const [key, setKey] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const createKey = useMutation({
    mutationFn: () => api.createKey(id),
    onSuccess: (made) => setKey(made.key),
    onError: report,
  })
  const remove = useMutation({
    mutationFn: () => api.deleteWorkflow(id),
    onSuccess: async () => {
      toast(`${definition.name} was deleted.`)
      await navigate({ to: "/" })
      client.removeQueries({ queryKey: ["workflow", id] })
      void client.invalidateQueries({ queryKey: workflowsQuery.queryKey })
    },
    onError: report,
  })
  const curl = `curl ${window.location.origin}/workflows/${id}/run \\
  -H "Authorization: Bearer ${key ?? "YOUR_KEY"}" \\
  -F "files[]=@paper.pdf" \\
  -F 'documents=[${definition.documents.length === 1 ? `"${definition.documents[0]!.key}"` : "null"}]'`

  return (
    <div className="divide-y">
      <Row
        title="Status"
        text="While it is on, papers from email, the API and this website are checked and the actions are sent."
      >
        <div className="flex items-center gap-3 text-sm">
          <Switch
            id="live"
            aria-label="Accept live papers"
            checked={status === "live"}
            disabled={setStatus.isPending}
            onCheckedChange={(on) =>
              asOwner("change the status", () =>
                setStatus.mutate(on ? "live" : "paused")
              )
            }
          />
          <label htmlFor="live">
            {status === "live"
              ? "On, accepting live papers"
              : status === "draft"
                ? "Draft, not accepting live papers yet"
                : "Paused, not accepting live papers"}
          </label>
        </div>
      </Row>

      <Row
        title="Send papers by email"
        text={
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
        }
      >
        {emailAddress ? (
          <div className="flex flex-wrap items-center gap-2">
            <code className="min-w-0 rounded-lg border bg-card px-3 py-1.5 font-mono text-xs/5 break-all">
              {emailAddress}
            </code>
            <CopyButton text={emailAddress} />
          </div>
        ) : owner ? (
          <p className="text-sm/6 text-muted-foreground">
            Email is not set up on this server yet.
          </p>
        ) : (
          <p className="text-sm/6 text-muted-foreground">
            The address is only shown to the owner.{" "}
            <Button variant="link" className="h-auto p-0" onClick={signIn}>
              Sign in
            </Button>
          </p>
        )}
      </Row>

      <Row
        title="Actions"
        text="What happens by itself when an answer is ready."
      >
        {definition.actions.length > 0 && (
          <ul className="mb-3 divide-y rounded-lg border bg-card">
            {definition.actions.map((a) => (
              <ActionRow key={a.id} action={a} />
            ))}
          </ul>
        )}
        {definition.actions.length === 0 && (
          <p className="mb-3 text-sm text-muted-foreground">Nothing is sent.</p>
        )}
        <Button variant="outline" size="sm" asChild>
          <Link to="/workflows/$id/edit" params={{ id }}>
            Change actions
          </Link>
        </Button>
      </Row>

      <Row
        title="API"
        text="Send papers from another program. It waits for the answer, up to 90 seconds."
      >
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
          {key ? (
            <div className="enter rounded-lg border border-primary/30 bg-primary/5 p-3.5">
              <p className="text-sm font-medium">
                Copy the key now. It is not shown again.
              </p>
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <code className="min-w-0 font-mono text-xs/5 break-all">
                  {key}
                </code>
                <CopyButton text={key} label="Copy key" />
              </div>
            </div>
          ) : (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className="w-fit"
                  disabled={createKey.isPending}
                >
                  {createKey.isPending && <Spinner />}Make a new key
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Make a new key?</AlertDialogTitle>
                  <AlertDialogDescription>
                    If this workflow already has a key, that one stops working.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={() =>
                      asOwner("make a key", () => createKey.mutate())
                    }
                  >
                    Make key
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm text-muted-foreground">Example</h3>
              <CopyButton text={curl} />
            </div>
            <Code>{curl}</Code>
          </div>
        </div>
      </Row>

      <Row
        title="Delete"
        text="Removes the rule, its runs, its tests and all papers. This cannot be undone."
      >
        <Button
          variant="destructive"
          size="sm"
          onClick={() =>
            asOwner("delete this workflow", () => setConfirmDelete(true))
          }
        >
          Delete workflow
        </Button>
        <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete {definition.name}?</AlertDialogTitle>
              <AlertDialogDescription>
                The rule, its runs, its tests and all papers will be gone for
                good.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep it</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                onClick={() => remove.mutate()}
              >
                Delete workflow
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </Row>
    </div>
  )
}
