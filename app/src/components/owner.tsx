import {
  createContext,
  use,
  useCallback,
  useMemo,
  useRef,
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
  /** Runs the action for the owner. A visitor is asked to sign in first, and then it goes on. */
  asOwner: (what: string, action: () => void) => void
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
  const [asked, setAsked] = useState<{ what: string | null } | null>(null)
  const waiting = useRef<(() => void) | null>(null)

  const asOwner = useCallback(
    async (what: string, action: () => void) => {
      // A fast click can come before the session is known.
      const known =
        client.getQueryData(sessionQuery.queryKey) ??
        (await client.ensureQueryData(sessionQuery).catch(() => null))
      if (known?.owner) return action()
      // Only the last request goes on, so clicking twice does not do it twice.
      waiting.current = action
      setAsked({ what })
    },
    [client]
  )
  const signIn = useCallback(() => {
    waiting.current = null
    setAsked({ what: null })
  }, [])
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
        waiting.current = null
        setAsked({ what: "do that" })
        void client.invalidateQueries({ queryKey: sessionQuery.queryKey })
      } else toast.error(error.message)
    },
    [client]
  )
  const value = useMemo(
    () => ({ owner, asOwner, signIn, signOut, report }),
    [owner, asOwner, signIn, signOut, report]
  )

  return (
    <OwnerContext value={value}>
      {children}
      <Dialog
        open={asked !== null}
        onOpenChange={(open) => !open && setAsked(null)}
      >
        <DialogContent>
          <SignInForm
            what={asked?.what ?? null}
            done={() => {
              setAsked(null)
              void client.invalidateQueries()
              const next = waiting.current
              waiting.current = null
              next?.()
            }}
          />
        </DialogContent>
      </Dialog>
    </OwnerContext>
  )
}

function SignInForm({ what, done }: { what: string | null; done: () => void }) {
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
        <DialogTitle>
          {what ? "Only the owner can do that" : "Owner sign in"}
        </DialogTitle>
        <DialogDescription className="leading-relaxed">
          {what
            ? `You are visiting, so you can look around and try sample papers. To ${what}, sign in with the owner key.`
            : "Visitors can look around and try sample papers. The owner can also change workflows and send their own papers."}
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
