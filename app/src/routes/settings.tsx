import { useState } from "react"
import { useForm } from "@tanstack/react-form"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { createFileRoute } from "@tanstack/react-router"
import { EyeIcon, EyeOffIcon, LockIcon } from "lucide-react"
import { toast } from "sonner"
import { z } from "zod"
import { useOwner } from "@/components/owner"
import {
  ErrorState,
  Page,
  PageHeader,
  Panel,
  RowsSkeleton,
  SettingRow,
} from "@/components/page"
import { CopyButton } from "@/components/understood"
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
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { api, type Settings } from "@/lib/api"
import { sessionQuery, settingsQuery } from "@/lib/queries"

export const Route = createFileRoute("/settings")({
  loader: () => ({ crumbs: [{ label: "Settings", to: "/settings" }] }),
  head: () => ({ meta: [{ title: "Settings · Papercheck" }] }),
  component: SettingsPage,
})

function SettingsPage() {
  const { owner, signIn } = useOwner()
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
          <Panel>
            <Empty className="py-14">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <LockIcon />
                </EmptyMedia>
                <EmptyTitle>Only the owner sees these</EmptyTitle>
                <EmptyDescription>
                  They hold email addresses and a secret. Everything else is
                  open for you to look at.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button variant="outline" onClick={signIn}>
                  Owner sign in
                </Button>
              </EmptyContent>
            </Empty>
          </Panel>
        ) : error && !data ? (
          <ErrorState error={error} retry={() => void refetch()} />
        ) : !data ? (
          <RowsSkeleton rows={3} />
        ) : (
          <div className="divide-y">
            <SettingRow
              title="Approved senders"
              text="Papers sent by email are only checked when they come from one of these addresses."
            >
              <Senders settings={data} />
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
  const { report } = useOwner()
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
    onSubmit: async ({ value }) => {
      try {
        client.setQueryData(
          settingsQuery.queryKey,
          await api.saveSettings(split(value.senders))
        )
        toast.success("Approved senders saved.")
      } catch (error) {
        report(error as Error)
      }
    },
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
      <form.Subscribe selector={(s) => s.isSubmitting}>
        {(busy) => (
          <Button type="submit" size="sm" className="w-fit" disabled={busy}>
            {busy && <Spinner />}Save senders
          </Button>
        )}
      </form.Subscribe>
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
