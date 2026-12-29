import { useState } from "react"
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query"
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router"
import { toast } from "sonner"
import { ActionRow } from "@/components/actions-editor"
import { CopyButton } from "@/components/copy-button"
import { useOwner } from "@/components/owner"
import { OwnerOnly, SettingRow as Row } from "@/components/page"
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
import { useAction } from "@/hooks/use-action"
import { useChangeStatus } from "@/hooks/use-change-status"
import { api } from "@/lib/api"
import { workflowQuery, workflowsQuery } from "@/lib/queries"
import { tabTitle } from "@/lib/title"

export const Route = createFileRoute("/workflows/$id/settings")({
  head: ({ matches }) => tabTitle("Settings", matches),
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
  const { owner } = useOwner()
  const { data: workflow } = useSuspenseQuery(workflowQuery(id))
  const { status, definition, emailAddress } = workflow
  const change = useChangeStatus(id)
  const [key, setKey] = useState<string | null>(null)

  const createKey = useAction({
    mutationFn: () => api.createKey(id),
    onSuccess: (made) => setKey(made.key),
  })
  const remove = useAction({
    mutationFn: () => api.deleteWorkflow(id),
    onSuccess: async () => {
      toast(`${definition.name} was deleted.`)
      await navigate({ to: "/" })
      client.removeQueries({ queryKey: ["workflow", id] })
      void client.invalidateQueries({ queryKey: workflowsQuery.queryKey })
    },
  })
  const curl = `curl ${window.location.origin}/workflows/${id}/run \\
  -H "Authorization: Bearer ${key ?? "YOUR_KEY"}" \\
  -F "files[]=@paper.pdf" \\
  -F 'documents=[${definition.documents.length === 1 ? `"${definition.documents[0]!.key}"` : "null"}]'`

  if (!owner) return <OwnerOnly />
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
            disabled={change.isPending}
            onCheckedChange={(on) =>
              void change.run({ status: on ? "live" : "paused" })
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
        title="Visitors"
        text="People who open this website without the owner key. They only see runs of sample papers, and never where answers are sent."
      >
        <div className="flex items-center gap-3 text-sm">
          <Switch
            id="public"
            aria-label="Show this workflow to visitors"
            checked={workflow.public}
            disabled={change.isPending}
            onCheckedChange={(on) => void change.run({ status, public: on })}
          />
          <label htmlFor="public">
            {workflow.public
              ? "Public, visitors can read the rule and try its sample papers"
              : "Private, only you can see it"}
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
        ) : (
          <p className="text-sm/6 text-muted-foreground">
            Email is not set up on this server yet.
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
                  <AlertDialogAction onClick={() => void createKey.run()}>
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
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="destructive" size="sm" disabled={remove.isPending}>
              Delete workflow
            </Button>
          </AlertDialogTrigger>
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
                onClick={() => void remove.run()}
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
