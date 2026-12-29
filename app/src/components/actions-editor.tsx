import { useState } from "react"
import { useForm } from "@tanstack/react-form"
import { useQuery } from "@tanstack/react-query"
import {
  MailIcon,
  PencilIcon,
  PlusIcon,
  Trash2Icon,
  WebhookIcon,
  WorkflowIcon,
} from "lucide-react"
import { z } from "zod"
import type { Action, ActionType, Verdict } from "@shared/types"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { verdictList, verdicts } from "@/components/verdict"
import { useTargetName } from "@/hooks/use-target-name"
import { workflowsQuery } from "@/lib/queries"
import { cn } from "@/lib/utils"

export const actionIcons: Record<ActionType, typeof MailIcon> = {
  email: MailIcon,
  webhook: WebhookIcon,
  workflow: WorkflowIcon,
}
const verbs: Record<ActionType, string> = {
  email: "Email",
  webhook: "Call",
  workflow: "Start",
}

const whenText = (when: Verdict[]) =>
  when.length === 3
    ? "After every run"
    : `When the answer is ${when.map((v) => verdicts[v].label.toLowerCase()).join(" or ")}`

export function ActionRow({
  action,
  children,
}: {
  action: Action
  children?: React.ReactNode
}) {
  const Icon = actionIcons[action.type]
  const nameOf = useTargetName()
  return (
    <li className="flex items-center gap-3 px-3.5 py-3 text-sm">
      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="truncate">
          {verbs[action.type]} {nameOf(action)}
        </p>
        <p className="text-xs text-muted-foreground">{whenText(action.when)}</p>
      </div>
      {children}
    </li>
  )
}

export function ActionsEditor({
  demo,
  workflowId,
  actions,
  onChange,
}: {
  /** Only another workflow can be started: this is a visitor's workflow. */
  demo: boolean
  /** The workflow these actions belong to, when it is saved already. */
  workflowId?: string
  actions: Action[]
  onChange: (actions: Action[]) => void
}) {
  const [editing, setEditing] = useState<Action | "new" | null>(null)
  const nameOf = useTargetName()
  return (
    <div>
      {actions.length > 0 && (
        <ul className="mb-3 divide-y rounded-lg border">
          {actions.map((a) => (
            <ActionRow key={a.id} action={a}>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Edit ${nameOf(a)}`}
                onClick={() => setEditing(a)}
              >
                <PencilIcon />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Remove ${nameOf(a)}`}
                onClick={() => onChange(actions.filter((x) => x.id !== a.id))}
              >
                <Trash2Icon />
              </Button>
            </ActionRow>
          ))}
        </ul>
      )}
      <Button variant="outline" size="sm" onClick={() => setEditing("new")}>
        <PlusIcon data-icon="inline-start" />
        Add an action
      </Button>
      <Dialog
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
      >
        <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
          {editing && (
            <ActionForm
              demo={demo}
              action={editing === "new" ? null : editing}
              taken={[
                workflowId,
                ...actions.filter((a) => a !== editing).map((a) => a.target),
              ]}
              save={(saved) => {
                onChange(
                  editing === "new"
                    ? [...actions, saved]
                    : actions.map((a) => (a.id === saved.id ? saved : a))
                )
                setEditing(null)
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

const targetRules: Record<ActionType, [(target: string) => boolean, string]> = {
  email: [
    (target) => z.email().safeParse(target).success,
    "Type a full email address.",
  ],
  webhook: [
    (target) => /^https:\/\/[^\s/]+\.[^\s/]+/.test(target),
    "Type a full address that starts with https://.",
  ],
  workflow: [(target) => target !== "", "Choose a workflow."],
}
const shape = z
  .object({
    type: z.enum(["email", "webhook", "workflow"]),
    target: z.string().trim(),
    when: z.array(z.enum(verdictList)).min(1, "Choose at least one answer."),
    subject: z.string(),
    body: z.string(),
  })
  .superRefine((a, ctx) => {
    const [ok, message] = targetRules[a.type]
    if (!ok(a.target))
      ctx.addIssue({ code: "custom", path: ["target"], message })
  })

function ActionForm({
  demo,
  action,
  taken,
  save,
}: {
  demo: boolean
  action: Action | null
  /** Ids of workflows that cannot be chosen, among other targets. */
  taken: (string | undefined)[]
  save: (action: Action) => void
}) {
  const form = useForm({
    defaultValues: {
      type: action?.type ?? (demo ? "workflow" : "email"),
      target: action?.target ?? "",
      when: action?.when ?? ["problem"],
      subject: action?.subject ?? "{{workflow}}: {{verdict}}",
      body: action?.body ?? "{{reason}}\n\n{{link}}",
    } as z.input<typeof shape>,
    validators: { onSubmit: shape },
    onSubmit: ({ value }) => {
      const { type, when, subject, body } = value
      save({
        id: action?.id ?? crypto.randomUUID().slice(0, 8),
        type,
        when,
        target: value.target.trim(),
        ...(type === "email" ? { subject, body } : {}),
      })
    },
  })
  return (
    <form
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault()
        e.stopPropagation()
        void form.handleSubmit()
      }}
    >
      <DialogHeader>
        <DialogTitle>{action ? "Edit action" : "Add an action"}</DialogTitle>
        <DialogDescription>
          Runs by itself when an answer is ready. Test runs never send anything.
        </DialogDescription>
      </DialogHeader>
      <form.Field name="type">
        {(field) => (
          <Field>
            <FieldLabel id="action-type">What to do</FieldLabel>
            <ToggleGroup
              type="single"
              variant="outline"
              aria-labelledby="action-type"
              value={field.state.value}
              onValueChange={(v) => {
                if (!v) return
                // An address is no workflow, and the other way round
                if (v === "workflow" || field.state.value === "workflow")
                  form.setFieldValue("target", "")
                field.handleChange(v as ActionType)
              }}
              className="w-full max-sm:flex-col max-sm:items-stretch"
            >
              <ToggleGroupItem
                value="email"
                disabled={demo}
                className="sm:flex-1"
              >
                <MailIcon />
                Send an email
              </ToggleGroupItem>
              <ToggleGroupItem
                value="webhook"
                disabled={demo}
                className="sm:flex-1"
              >
                <WebhookIcon />
                Call a webhook
              </ToggleGroupItem>
              <ToggleGroupItem value="workflow" className="sm:flex-1">
                <WorkflowIcon />
                Start a workflow
              </ToggleGroupItem>
            </ToggleGroup>
            {demo && (
              <FieldDescription>
                Off in this demo: the free plan can't email unverified
                addresses, and webhooks are for the owner only.
              </FieldDescription>
            )}
          </Field>
        )}
      </form.Field>
      <form.Field name="when" mode="array">
        {(field) => (
          <FieldSet>
            <FieldLegend variant="label">When the answer is</FieldLegend>
            <div className="flex flex-wrap gap-x-5 gap-y-3">
              {verdictList.map((v) => {
                const { icon: Icon, label, text } = verdicts[v]
                return (
                  <label key={v} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={field.state.value.includes(v)}
                      onCheckedChange={(on) =>
                        field.handleChange(
                          verdictList.filter((x) =>
                            x === v
                              ? on === true
                              : field.state.value.includes(x)
                          )
                        )
                      }
                    />
                    <Icon className={cn("size-4", text)} aria-hidden />
                    {label}
                  </label>
                )
              })}
            </div>
            <FieldError errors={field.state.meta.errors} />
          </FieldSet>
        )}
      </form.Field>
      <form.Subscribe selector={(s) => s.values.type}>
        {(type) => (
          <>
            <form.Field name="target">
              {(field) =>
                type === "workflow" ? (
                  <NextWorkflow
                    demo={demo}
                    value={field.state.value}
                    onChange={field.handleChange}
                    errors={field.state.meta.errors}
                    taken={taken}
                  />
                ) : (
                  <Field data-invalid={field.state.meta.errors.length > 0}>
                    <FieldLabel htmlFor="action-target">
                      {type === "email" ? "Send to" : "Address"}
                    </FieldLabel>
                    <Input
                      id="action-target"
                      inputMode={type === "email" ? "email" : "url"}
                      autoComplete="off"
                      placeholder={
                        type === "email" ? "name@company.com" : "https://"
                      }
                      aria-invalid={field.state.meta.errors.length > 0}
                      value={field.state.value}
                      onChange={(e) => field.handleChange(e.target.value)}
                    />
                    <FieldError errors={field.state.meta.errors} />
                    {type === "webhook" && (
                      <FieldDescription>
                        We send the answer and the values as signed JSON, and
                        try up to 5 times.
                      </FieldDescription>
                    )}
                  </Field>
                )
              }
            </form.Field>
            {type === "email" && (
              <>
                <form.Field name="subject">
                  {(field) => (
                    <Field>
                      <FieldLabel htmlFor="action-subject">Subject</FieldLabel>
                      <Input
                        id="action-subject"
                        value={field.state.value}
                        onChange={(e) => field.handleChange(e.target.value)}
                      />
                    </Field>
                  )}
                </form.Field>
                <form.Field name="body">
                  {(field) => (
                    <Field>
                      <FieldLabel htmlFor="action-body">Message</FieldLabel>
                      <Textarea
                        id="action-body"
                        rows={4}
                        value={field.state.value}
                        onChange={(e) => field.handleChange(e.target.value)}
                      />
                      <FieldDescription>
                        You can use {"{{workflow}}"}, {"{{verdict}}"},{" "}
                        {"{{reason}}"} and {"{{link}}"}.
                      </FieldDescription>
                    </Field>
                  )}
                </form.Field>
              </>
            )}
          </>
        )}
      </form.Subscribe>
      <DialogFooter>
        <Button type="submit">{action ? "Save action" : "Add action"}</Button>
      </DialogFooter>
    </form>
  )
}

function NextWorkflow({
  demo,
  value,
  onChange,
  errors,
  taken,
}: {
  demo: boolean
  value: string
  onChange: (id: string) => void
  errors: React.ComponentProps<typeof FieldError>["errors"]
  taken: (string | undefined)[]
}) {
  const { data = [], isSuccess } = useQuery(workflowsQuery)
  const choices = data.filter(
    (w) =>
      w.canEdit && (w.madeBy === "visitor") === demo && !taken.includes(w.id)
  )
  const invalid = Boolean(errors?.length)
  return (
    <Field data-invalid={invalid}>
      <FieldLabel htmlFor="action-target">Workflow</FieldLabel>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger
          id="action-target"
          className="w-full"
          aria-invalid={invalid}
          disabled={choices.length === 0}
        >
          <SelectValue
            placeholder={
              isSuccess && choices.length === 0
                ? "There is no other workflow yet"
                : "Choose a workflow"
            }
          />
        </SelectTrigger>
        <SelectContent position="popper">
          {choices.map((w) => (
            <SelectItem key={w.id} value={w.id}>
              {w.name}
              {w.status !== "live" && (
                <span className="text-muted-foreground">not live</span>
              )}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <FieldError errors={errors} />
      <FieldDescription>
        It checks the same papers with its own rule, if it is live. A chain
        stops after 3 runs.
      </FieldDescription>
    </Field>
  )
}
