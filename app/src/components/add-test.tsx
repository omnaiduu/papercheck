import { useState } from "react"
import { useForm } from "@tanstack/react-form"
import { toast } from "sonner"
import { z } from "zod"
import type { DocumentKind, Verdict } from "@shared/types"
import { PaperPicker, usePapers } from "@/components/paper-picker"
import { Button } from "@/components/ui/button"
import {
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { VerdictChoice } from "@/components/verdict-choice"
import { useAction } from "@/hooks/use-action"
import { api } from "@/lib/api"

export function AddTest({
  id,
  documents,
  done,
}: {
  id: string
  documents: DocumentKind[]
  done: () => void
}) {
  const papers = usePapers()
  const save = useAction({
    mutationFn: ({ name, expected }: { name: string; expected: Verdict }) =>
      api.addTest(id, name, expected, papers.files),
    onSuccess: () => {
      toast.success("Test saved.")
      done()
    },
  })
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
    onSubmit: ({ value }) => {
      setNoPapers(papers.papers.length === 0)
      if (papers.papers.length > 0)
        return save.run({ name: value.name.trim(), expected: value.expected! })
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
        <Button
          type="submit"
          disabled={
            save.isPending || papers.working !== null || papers.blocked !== null
          }
        >
          {save.isPending && <Spinner />}Save test
        </Button>
      </DialogFooter>
    </form>
  )
}
