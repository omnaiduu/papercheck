import {
  createContext,
  use,
  useCallback,
  useMemo,
  useState,
  type ReactNode,
} from "react"
import { useForm } from "@tanstack/react-form"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { z } from "zod"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { ApiFailure, api } from "@/lib/api"
import { sessionQuery } from "@/lib/queries"

interface Owner {
  owner: boolean
  signIn: () => void
  signOut: () => void
  /** Shows a failed request in words, or the sign-in dialog when the session ended. */
  report: (error: Error) => void
}
const OwnerContext = createContext<Owner | null>(null)
export function useOwner() {
  const value = use(OwnerContext)
  if (!value) throw new Error("useOwner needs OwnerProvider")
  return value
}

export function OwnerProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient()
  const { data: session } = useQuery(sessionQuery)
  const owner = session?.owner ?? false
  const [asked, setAsked] = useState(false)
  const signIn = useCallback(() => setAsked(true), [])
  const signOut = useCallback(async () => {
    try {
      await api.signOut()
      // Asks for everything again and forgets the old answers: they held private papers and the webhook secret
      await client.resetQueries()
      toast("You are signed out. You can still look around.")
    } catch (error) {
      toast.error((error as Error).message)
    }
  }, [client])
  const report = useCallback(
    (error: Error) => {
      if (error instanceof ApiFailure && error.status === 401) {
        setAsked(true)
        void client.invalidateQueries({ queryKey: sessionQuery.queryKey })
      } else toast.error(error.message)
    },
    [client]
  )
  const value = useMemo(
    () => ({ owner, signIn, signOut, report }),
    [owner, signIn, signOut, report]
  )

  return (
    <OwnerContext value={value}>
      {children}
      <Dialog open={asked} onOpenChange={setAsked}>
        <DialogContent>
          <SignInForm
            done={() => {
              setAsked(false)
              void client.invalidateQueries()
            }}
          />
        </DialogContent>
      </Dialog>
    </OwnerContext>
  )
}

function SignInForm({ done }: { done: () => void }) {
  const client = useQueryClient()
  const [refused, setRefused] = useState<string | null>(null)
  const form = useForm({
    defaultValues: { key: "" },
    validators: {
      onSubmit: z.object({ key: z.string().min(1, "Type the owner key.") }),
    },
    onSubmit: async ({ value }) => {
      setRefused(null)
      try {
        client.setQueryData(sessionQuery.queryKey, await api.signIn(value.key))
        done()
      } catch (error) {
        setRefused((error as Error).message)
      }
    },
  })
  return (
    <form
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault()
        void form.handleSubmit()
      }}
    >
      <DialogHeader>
        <DialogTitle>Owner sign in</DialogTitle>
        <DialogDescription className="leading-relaxed">
          You don't need this to try the app. It is for the person who runs it:
          settings, live email replies and webhooks.
        </DialogDescription>
      </DialogHeader>
      <form.Field name="key">
        {(field) => {
          const invalid = refused !== null || field.state.meta.errors.length > 0
          return (
            <Field data-invalid={invalid}>
              <FieldLabel htmlFor="owner-key">Owner key</FieldLabel>
              <Input
                id="owner-key"
                type="password"
                autoComplete="current-password"
                autoFocus
                aria-invalid={invalid}
                value={field.state.value}
                onChange={(e) => field.handleChange(e.target.value)}
              />
              {refused ? (
                <FieldError>{refused}</FieldError>
              ) : (
                <FieldError errors={field.state.meta.errors} />
              )}
            </Field>
          )
        }}
      </form.Field>
      <DialogFooter>
        <form.Subscribe selector={(s) => s.isSubmitting}>
          {(busy) => (
            <Button type="submit" disabled={busy}>
              {busy && <Spinner />}
              Sign in
            </Button>
          )}
        </form.Subscribe>
      </DialogFooter>
    </form>
  )
}
