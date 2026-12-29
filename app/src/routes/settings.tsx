import { useState } from "react"
import { useForm } from "@tanstack/react-form"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Link, createFileRoute } from "@tanstack/react-router"
import { EyeIcon, EyeOffIcon } from "lucide-react"
import { toast } from "sonner"
import { z } from "zod"
import { dayIn, isZone } from "@shared/day"
import { CopyButton } from "@/components/copy-button"
import { useOwner } from "@/components/owner"
import {
  ErrorState,
  LoadError,
  Page,
  PageHeader,
  OwnerOnly,
  RowsSkeleton,
  SettingRow,
} from "@/components/page"
import { Button } from "@/components/ui/button"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { useAction } from "@/hooks/use-action"
import { api, type Settings } from "@/lib/api"
import { ago, day, plural } from "@/lib/format"
import { emailsQuery, sessionQuery, settingsQuery } from "@/lib/queries"

export const Route = createFileRoute("/settings")({
  loader: () => ({ crumbs: [{ label: "Settings", to: "/settings" }] }),
  head: () => ({ meta: [{ title: "Settings · Papercheck" }] }),
  component: SettingsPage,
})

function SettingsPage() {
  const { owner } = useOwner()
  const session = useQuery(sessionQuery)
  const { data, error, refetch } = useQuery({
    ...settingsQuery,
    enabled: owner,
  })
  return (
    <Page>
      <PageHeader
        title="Settings"
        description="These apply to every workflow."
      />
      <div className="mt-8">
        {!owner && !session.isPending ? (
          <OwnerOnly />
        ) : error && !data ? (
          <ErrorState error={error} retry={() => void refetch()} />
        ) : !data ? (
          <RowsSkeleton rows={3} />
        ) : (
          <div className="divide-y">
            <SettingRow
              title="Approved senders"
              text="Papers sent to your own workflow addresses are only checked when they come from one of these people. Visitors have addresses of their own."
            >
              <Senders settings={data} />
            </SettingRow>
            <SettingRow
              title="Time zone"
              text="Decides which day “today” is in your rules. Papers that visitors send on the website use the time zone of their browser instead."
            >
              <TimeZone settings={data} />
            </SettingRow>
            <SettingRow
              title="Recent emails"
              text="The last 50 from approved senders, and what became of them."
            >
              <Emails />
            </SettingRow>
            <SettingRow
              title="Email domain"
              text="Each workflow has its own address there. You find it in the settings of the workflow."
            >
              {data.emailDomain ? (
                <code className="font-mono text-sm">{data.emailDomain}</code>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Email is not set up on this server yet.
                </p>
              )}
            </SettingRow>
            <SettingRow
              title="Webhook secret"
              text="Your system can use it to check that a call really came from here. Calls are signed the Standard Webhooks way."
            >
              <Secret value={data.webhookSecret} />
            </SettingRow>
          </div>
        )}
      </div>
    </Page>
  )
}

const replies = {
  sent: "Reply sent.",
  pending: "The reply is on its way.",
  failed: "The reply was not sent.",
  skipped_test: "",
}
function Emails() {
  const { data, error, refetch } = useQuery(emailsQuery)
  if (error && !data)
    return <LoadError error={error} retry={() => void refetch()} />
  if (!data) return <RowsSkeleton rows={2} />
  const { emails, refused } = data
  return (
    <div className="grid gap-4 text-sm/6">
      {emails.length === 0 ? (
        <p className="text-muted-foreground">No email has arrived yet.</p>
      ) : (
        <ul className="max-h-96 divide-y overflow-y-auto rounded-xl border bg-card">
          {emails.map((e) => (
            <li key={e.id} className="px-4 py-3">
              <p className="flex flex-wrap justify-between gap-x-4">
                <span className="font-medium">{e.workflowName}</span>
                <time dateTime={e.at} className="text-muted-foreground">
                  {ago(e.at)}
                </time>
              </p>
              <p>
                {e.runId ? (
                  <Link
                    to="/runs/$id"
                    params={{ id: e.runId }}
                    className="underline underline-offset-4"
                  >
                    See the result
                  </Link>
                ) : (
                  <>Not checked. {e.reason}</>
                )}
              </p>
              {e.reply && (
                <p
                  className={
                    e.reply.status === "failed"
                      ? "text-problem"
                      : "text-muted-foreground"
                  }
                >
                  {replies[e.reply.status]}
                  {e.reply.status !== "sent" && ` ${e.reply.response ?? ""}`}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {refused.length > 0 && (
        <div className="text-muted-foreground">
          <p>Left without an answer:</p>
          <ul className="list-disc pl-5">
            {refused.map((r) => (
              <li key={r.reason}>
                {r.reason} {plural(r.count, "time")}, last {ago(r.lastAt)}.
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

const split = (text: string) => [
  ...new Set(
    text
      .split(/[\s,;]+/)
      .filter(Boolean)
      .map((a) => a.toLowerCase())
  ),
]
function Senders({ settings }: { settings: Settings }) {
  const client = useQueryClient()
  const save = useAction({
    mutationFn: api.saveSettings,
    onSuccess: (saved) => {
      client.setQueryData(settingsQuery.queryKey, saved)
      toast.success("Approved senders saved.")
    },
  })
  const form = useForm({
    defaultValues: { senders: settings.approvedSenders.join("\n") },
    validators: {
      onSubmit: z.object({
        senders: z.string().superRefine((text, ctx) => {
          const wrong = split(text).filter(
            (a) => !z.email().safeParse(a).success
          )
          if (wrong.length)
            ctx.addIssue({
              code: "custom",
              message: `Not a full email address: ${wrong.join(", ")}`,
            })
        }),
      }),
    },
    onSubmit: ({ value }) =>
      save.run({ approvedSenders: split(value.senders) }),
  })
  return (
    <form
      className="grid max-w-lg gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        void form.handleSubmit()
      }}
    >
      <form.Field name="senders">
        {(field) => (
          <Field data-invalid={field.state.meta.errors.length > 0}>
            <FieldLabel htmlFor="senders">Email addresses</FieldLabel>
            <Textarea
              id="senders"
              rows={5}
              placeholder="name@company.com"
              autoCapitalize="none"
              spellCheck={false}
              aria-invalid={field.state.meta.errors.length > 0}
              value={field.state.value}
              onChange={(e) => field.handleChange(e.target.value)}
            />
            <FieldError errors={field.state.meta.errors} />
            <FieldDescription>
              One on each line. With none, no email is accepted.
            </FieldDescription>
          </Field>
        )}
      </form.Field>
      <Button
        type="submit"
        size="sm"
        className="w-fit"
        disabled={save.isPending}
      >
        {save.isPending && <Spinner />}Save senders
      </Button>
    </form>
  )
}

const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone
function TimeZone({ settings }: { settings: Settings }) {
  const client = useQueryClient()
  const [zone, setZone] = useState(settings.timeZone)
  const typed = zone.trim()
  const known = isZone(typed)
  const save = useAction({
    mutationFn: api.saveSettings,
    onSuccess: (saved) => {
      client.setQueryData(settingsQuery.queryKey, saved)
      setZone(saved.timeZone)
      toast.success("Time zone saved. New checks use it.")
    },
  })
  return (
    <form
      className="grid max-w-lg gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        void save.run({ timeZone: typed })
      }}
    >
      <Field data-invalid={!known}>
        <FieldLabel htmlFor="time-zone">Your time zone</FieldLabel>
        <Input
          id="time-zone"
          list="time-zones"
          autoComplete="off"
          spellCheck={false}
          aria-invalid={!known}
          value={zone}
          onChange={(e) => setZone(e.target.value)}
        />
        <datalist id="time-zones">
          {Intl.supportedValuesOf("timeZone").map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        {known ? (
          <FieldDescription>
            It is {day(dayIn(typed, new Date()), true)} there now.
          </FieldDescription>
        ) : (
          <FieldError>
            Write a time zone such as Asia/Kolkata or Europe/Berlin.
          </FieldError>
        )}
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          size="sm"
          disabled={!known || typed === settings.timeZone || save.isPending}
        >
          {save.isPending && <Spinner />}Save time zone
        </Button>
        {isZone(browserZone) && browserZone !== typed && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => setZone(browserZone)}
          >
            Use {browserZone}, as in this browser
          </Button>
        )}
      </div>
    </form>
  )
}

function Secret({ value }: { value: string }) {
  const [shown, setShown] = useState(false)
  return (
    <div className="flex flex-wrap items-center gap-2">
      <code className="min-w-0 rounded-lg border bg-card px-3 py-1.5 font-mono text-xs/5 break-all">
        {shown ? value : "•".repeat(24)}
      </code>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={shown ? "Hide the secret" : "Show the secret"}
        onClick={() => setShown(!shown)}
      >
        {shown ? <EyeOffIcon /> : <EyeIcon />}
      </Button>
      <CopyButton text={value} />
    </div>
  )
}
