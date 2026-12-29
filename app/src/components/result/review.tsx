import { useState } from "react"
import { useForm } from "@tanstack/react-form"
import { useQueryClient } from "@tanstack/react-query"
import { PencilIcon } from "lucide-react"
import { toast } from "sonner"
import { z } from "zod"
import type { RunDetail, Verdict } from "@shared/types"
import { Button } from "@/components/ui/button"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { VerdictChoice } from "@/components/verdict-choice"
import { useAction } from "@/hooks/use-action"
import { api } from "@/lib/api"
import { plural } from "@/lib/format"
import { refreshResults, runQuery } from "@/lib/queries"
import { cn } from "@/lib/utils"
import type { Editing } from "./view"

/** Where the owner sets the answer after looking at the paper. */
export function Review({
  run,
  editing,
  setEditing,
}: {
  run: RunDetail
  editing: Editing
  setEditing: (on: boolean) => void
}) {
  const client = useQueryClient()
  const [open, setOpen] = useState(run.needsReview)
  const count = Object.keys(editing.corrections).length
  const save = useAction({
    mutationFn: (answer: { verdict: Verdict; note: string }) =>
      api.reviewRun(run.id, {
        ...answer,
        ...(count ? { corrections: editing.corrections } : {}),
      }),
    onSuccess: (next) => {
      client.setQueryData(runQuery(run.id).queryKey, next)
      void refreshResults(client, run.workflowId)
      toast.success("Review saved.")
      setOpen(false)
      setEditing(false)
    },
  })
  const form = useForm({
    defaultValues: {
      verdict: run.review?.verdict ?? (null as Verdict | null),
      note: run.review?.note ?? "",
    },
    validators: {
      onSubmit: z.object({
        verdict: z
          .enum(["pass", "problem", "not_sure"])
          .nullable()
          .refine((v) => v !== null, "Choose an answer."),
        note: z.string(),
      }),
    },
    onSubmit: ({ value }) =>
      save.run({ verdict: value.verdict!, note: value.note.trim() }),
  })
  if (!open)
    return (
      <section className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <p className="text-muted-foreground">
          {run.review
            ? "A person has checked this result."
            : "Does the paper say something else?"}
        </p>
        <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
          {run.review ? "Change the review" : "Set the answer yourself"}
        </Button>
      </section>
    )
  return (
    <section
      aria-label="Review"
      className={cn(
        "rounded-xl border bg-card p-4 sm:p-5",
        run.needsReview && "border-unsure/40"
      )}
    >
      <h2 className="font-medium">
        {run.needsReview ? "This one needs you" : "Review"}
      </h2>
      <p className="mt-0.5 text-sm/6 text-muted-foreground">
        Look at the paper, then set the answer. The app's own answer is kept.
      </p>
      <form
        className="mt-4 grid gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          void form.handleSubmit()
        }}
      >
        <form.Field name="verdict">
          {(field) => (
            <Field data-invalid={field.state.meta.errors.length > 0}>
              <FieldLabel id="review-verdict">Your answer</FieldLabel>
              <VerdictChoice
                labelledBy="review-verdict"
                value={field.state.value}
                onChange={field.handleChange}
              />
              <FieldError errors={field.state.meta.errors} />
            </Field>
          )}
        </form.Field>
        <form.Field name="note">
          {(field) => (
            <Field>
              <FieldLabel htmlFor="review-note">
                Note{" "}
                <span className="font-normal text-muted-foreground">
                  (optional)
                </span>
              </FieldLabel>
              <Textarea
                id="review-note"
                rows={2}
                placeholder="What you saw on the paper"
                value={field.state.value}
                onChange={(e) => field.handleChange(e.target.value)}
              />
            </Field>
          )}
        </form.Field>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" disabled={save.isPending}>
            {save.isPending && <Spinner />}Save review
          </Button>
          {run.readings && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => setEditing(!editing.on)}
            >
              {!editing.on && <PencilIcon data-icon="inline-start" />}
              {editing.on ? "Stop correcting" : "Correct a value"}
            </Button>
          )}
          <span
            className="text-sm text-muted-foreground tabular-nums"
            aria-live="polite"
          >
            {editing.on &&
              (count
                ? `${plural(count, "value")} corrected`
                : "Type over a wrong value")}
          </span>
        </div>
      </form>
    </section>
  )
}
