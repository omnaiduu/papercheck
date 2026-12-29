import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query"
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router"
import { toast } from "sonner"
import { ActionRow } from "@/components/actions-editor"
import { useOwner } from "@/components/owner"
import { OwnerOnly, SettingRow as Row } from "@/components/page"
import { ApiWay, EmailWay } from "@/components/send-ways"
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

function Settings() {
  const { id } = Route.useParams()
  const client = useQueryClient()
  const navigate = useNavigate()
  const { owner } = useOwner()
  const { data: workflow } = useSuspenseQuery(workflowQuery(id))
  const { status, definition } = workflow
  const demo = workflow.madeBy === "visitor"
  const change = useChangeStatus(id)
  const remove = useAction({
    mutationFn: () => api.deleteWorkflow(id),
    onSuccess: async () => {
      toast(`${definition.name} was deleted.`)
      await navigate({ to: "/" })
      client.removeQueries({ queryKey: ["workflow", id] })
      void client.invalidateQueries({ queryKey: workflowsQuery.queryKey })
    },
  })
  if (!workflow.canEdit) return <OwnerOnly />
  return (
    <div className="divide-y">
      <Row
        title="Status"
        text="While it is on, papers from this website, email and the API are checked."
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

      {!demo && (
        <Row
          title="Visitors"
          text="People who open this website without the owner key. They can send papers to it, and see only their own and the sample papers. They never see where answers are sent."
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
                ? "Public, visitors can read the rule and use it"
                : "Private, only you can see it"}
            </label>
          </div>
        </Row>
      )}

      <Row
        title="Send papers by email"
        text={
          owner && !demo ? (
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
          ) : (
            "Attach PDFs or photos. The address is yours alone and works for 24 hours."
          )
        }
      >
        <EmailWay workflow={workflow} />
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
        <ApiWay workflow={workflow} />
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
