import type { ReactNode } from "react"
import { Link } from "@tanstack/react-router"
import {
  CloudOffIcon,
  FileQuestionIcon,
  LockIcon,
  type LucideIcon,
} from "lucide-react"
import { useOwner } from "@/components/owner"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"

export function Page({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        "mx-auto w-full max-w-[1120px] px-4 py-6 sm:px-6 sm:py-8 lg:px-8",
        className
      )}
    >
      {children}
    </div>
  )
}

export function PageHeader({
  title,
  description,
  actions,
  above,
}: {
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
  above?: ReactNode
}) {
  return (
    <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        {above}
        <h1 className="text-2xl font-semibold tracking-tight wrap-anywhere">
          {title}
        </h1>
        {description && (
          <div className="mt-1.5 max-w-[62ch] text-sm/6 wrap-anywhere text-muted-foreground">
            {description}
          </div>
        )}
      </div>
      {actions && (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {actions}
        </div>
      )}
    </header>
  )
}

export function Section({
  title,
  description,
  action,
  children,
  className,
}: {
  title: ReactNode
  description?: ReactNode
  action?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={className}>
      <div className="mb-3 flex min-h-7 flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 basis-40">
          <h2 className="text-sm font-medium">{title}</h2>
          {description && (
            <p className="mt-0.5 text-sm text-muted-foreground">
              {description}
            </p>
          )}
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}

export function Panel({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <div className={cn("rounded-xl border bg-card", className)}>{children}</div>
  )
}

export function PageSkeleton() {
  return (
    <Page>
      <div role="status" aria-label="Loading">
        <Skeleton className="h-7 w-48" />
        <Skeleton className="mt-3.5 h-3.5 w-80 max-w-full" />
        <div className="mt-8 grid gap-3">
          {[0, 1, 2].map((n) => (
            <Skeleton key={n} className="h-23 rounded-xl" />
          ))}
        </div>
      </div>
    </Page>
  )
}
export function RowsSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div
      role="status"
      aria-label="Loading"
      className="grid gap-px overflow-hidden rounded-xl border"
    >
      {Array.from({ length: rows }, (_, n) => (
        <div key={n} className="flex items-center gap-4 bg-card px-4 py-4">
          <Skeleton className="h-5 w-20 rounded-full" />
          <Skeleton className="h-3.5 flex-1" />
          <Skeleton className="hidden h-3.5 w-16 sm:block" />
        </div>
      ))}
    </div>
  )
}

/** A place with nothing in it: what it is, and what to do next. */
export function Nothing({
  icon: Icon,
  title,
  text,
  children,
  isPage,
  ...props
}: {
  icon: LucideIcon
  title: string
  text: ReactNode
  children?: ReactNode
  /** The whole page is this, so the title is its main heading. */
  isPage?: boolean
  role?: "alert"
}) {
  return (
    <Panel>
      <Empty className="py-14" {...props}>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Icon />
          </EmptyMedia>
          <EmptyTitle role="heading" aria-level={isPage ? 1 : 2}>
            {title}
          </EmptyTitle>
          <EmptyDescription>{text}</EmptyDescription>
        </EmptyHeader>
        {children && (
          <EmptyContent className="flex-row flex-wrap justify-center">
            {children}
          </EmptyContent>
        )}
      </Empty>
    </Panel>
  )
}

export const LoadError = ({
  error,
  retry,
  isPage,
}: {
  error: Pick<Error, "message">
  retry: () => void
  isPage?: boolean
}) => (
  <Nothing
    isPage={isPage}
    role="alert"
    icon={CloudOffIcon}
    title="This could not be loaded"
    text={error.message}
  >
    <Button onClick={retry}>Try again</Button>
  </Nothing>
)
export const ErrorState = (props: Parameters<typeof LoadError>[0]) => (
  <Page>
    <LoadError {...props} isPage />
  </Page>
)
export function NotFoundState() {
  const { owner, signIn } = useOwner()
  return (
    <Page>
      <title>Not found · Papercheck</title>
      <Nothing
        isPage
        role="alert"
        icon={FileQuestionIcon}
        title="There is nothing here"
        text={
          owner
            ? "It may have been deleted, or the address may be wrong."
            : "The address may be wrong, or only the owner can see it."
        }
      >
        <Button variant="outline" asChild>
          <Link to="/">All workflows</Link>
        </Button>
        {!owner && (
          <Button variant="ghost" onClick={signIn}>
            Owner sign in
          </Button>
        )}
      </Nothing>
    </Page>
  )
}
export function OwnerOnly() {
  const { signIn } = useOwner()
  return (
    <Nothing
      icon={LockIcon}
      title="Only the owner sees this"
      text="It holds email addresses, live papers or a secret."
    >
      <Button variant="outline" onClick={signIn}>
        Owner sign in
      </Button>
    </Nothing>
  )
}

export function SettingRow({
  title,
  text,
  children,
}: {
  title: string
  text: ReactNode
  children: ReactNode
}) {
  return (
    <section className="grid grid-cols-[minmax(0,1fr)] gap-4 py-7 first:pt-0 md:grid-cols-[16rem_minmax(0,1fr)] md:gap-10">
      <div>
        <h2 className="text-sm font-medium">{title}</h2>
        <p className="mt-1 text-sm/6 text-muted-foreground">{text}</p>
      </div>
      <div>{children}</div>
    </section>
  )
}
