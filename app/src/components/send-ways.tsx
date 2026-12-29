/** Other ways to send papers: by email, and from another program. */
import { Fragment, useEffect, useRef, useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import type { EmailLog, Workflow } from "@shared/types"
import { CopyButton } from "@/components/copy-button"
import { useOwner } from "@/components/owner"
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
import { useAction } from "@/hooks/use-action"
import { api } from "@/lib/api"
import { ago } from "@/lib/format"
import { emailsQuery, refreshResults, workflowQuery } from "@/lib/queries"
import { samplesFor } from "@/lib/samples"

/** While a visitor has an address, looks for new emails, so that a result appears without loading the page again. */
export function useEmailWatch({ id, emailAddress }: Workflow) {
  const client = useQueryClient()
  const { owner } = useOwner()
  const { data } = useQuery({
    ...emailsQuery,
    enabled: !owner && emailAddress !== null,
    refetchInterval: 5_000,
  })
  const newest =
    data && (data.emails.find((e) => e.workflowId === id)?.id ?? "")
  const seen = useRef(newest)
  useEffect(() => {
    if (seen.current !== undefined && newest !== seen.current)
      void refreshResults(client, id)
    seen.current = newest
  }, [client, id, newest])
}

export function EmailWay({ workflow }: { workflow: Workflow }) {
  const { id, emailAddress, emailOn } = workflow
  const { owner } = useOwner()
  const client = useQueryClient()
  const { data: log } = useQuery({
    ...emailsQuery,
    enabled: !owner && emailAddress !== null,
  })
  const ask = useAction({
    mutationFn: () => api.giveAddress(id),
    onSuccess: (saved) =>
      client.setQueryData(workflowQuery(id).queryKey, saved),
  })
  if (!emailOn || (owner && !emailAddress))
    return (
      <p className="text-sm/6 text-muted-foreground">
        {emailOn
          ? "Only visitors can get an address for this workflow."
          : "Email is not set up on this server yet."}
      </p>
    )
  if (!emailAddress)
    return (
      <Button
        variant="outline"
        size="sm"
        disabled={ask.isPending}
        onClick={() => void ask.run()}
      >
        {ask.isPending && <Spinner />}Get an email address
      </Button>
    )
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <code className="min-w-0 rounded-lg border bg-card px-3 py-1.5 font-mono text-xs/5 break-all">
          {emailAddress}
        </code>
        <CopyButton text={emailAddress} />
      </div>
      {!owner && (
        <>
          <p className="max-w-[60ch] text-sm/6 text-muted-foreground">
            The result shows up here, not in your inbox. We cannot email it
            back, because this demo uses a free email plan.
          </p>
          <Arrived emails={log?.emails.filter((e) => e.workflowId === id)} />
        </>
      )}
    </div>
  )
}

function Arrived({ emails }: { emails: EmailLog["emails"] | undefined }) {
  if (!emails?.length)
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner className="size-3.5" />
        Waiting for your first email
      </p>
    )
  return (
    <ul
      aria-label="Emails that arrived"
      aria-live="polite"
      className="divide-y rounded-lg border bg-card text-sm"
    >
      {emails.map((e) => (
        <li
          key={e.id}
          className="flex items-baseline justify-between gap-4 px-3.5 py-2.5"
        >
          {e.runId ? (
            <Link
              to="/runs/$id"
              params={{ id: e.runId }}
              className="underline underline-offset-4"
            >
              See the result
            </Link>
          ) : (
            <span className="min-w-0">Not checked. {e.reason}</span>
          )}
          <time
            dateTime={e.at}
            className="shrink-0 text-xs text-muted-foreground"
          >
            {ago(e.at)}
          </time>
        </li>
      ))}
    </ul>
  )
}

export function ApiWay({ workflow }: { workflow: Workflow }) {
  const { id, definition } = workflow
  // With a sample, the command works as it is once the key is in it
  const sample = samplesFor(workflow)[0]
  const files = sample?.files.map((f) => f.name) ?? ["paper.pdf"]
  const [only, another] = definition.documents
  const kinds = sample
    ? sample.files.map((f) => f.document)
    : [only && !another ? only.key : null]
  const [key, setKey] = useState<string | null>(null)
  const createKey = useAction({
    mutationFn: () => api.createKey(id),
    onSuccess: (made) => setKey(made.key),
  })
  const curl = `curl ${window.location.origin}/workflows/${id}/run \\
  -H "Authorization: Bearer ${key ?? "YOUR_KEY"}" \\
${files.map((name) => `  -F "files[]=@${name}" \\\n`).join("")}  -F 'documents=${JSON.stringify(kinds)}'`
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      {key ? (
        <div className="enter rounded-lg border border-primary/30 bg-primary/5 p-3.5">
          <p className="text-sm font-medium">
            Copy the key now. It is not shown again.
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <code className="min-w-0 font-mono text-xs/5 break-all">{key}</code>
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
                If you already have a key for this workflow, that one stops
                working.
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
        <p className="mb-2 text-sm/6 text-muted-foreground">
          {sample ? (
            <>
              Download the sample first:{" "}
              {files.map((name, i) => (
                <Fragment key={name}>
                  {i > 0 && ", "}
                  <a
                    href={`/samples/${name}`}
                    download
                    className="text-foreground underline underline-offset-4"
                  >
                    {name}
                  </a>
                </Fragment>
              ))}
            </>
          ) : (
            "Put the name of your own file in place of paper.pdf."
          )}
        </p>
        <pre
          tabIndex={0}
          className="overflow-x-auto rounded-lg border bg-card p-3.5 font-mono text-xs/5"
        >
          {curl}
        </pre>
      </div>
    </div>
  )
}
