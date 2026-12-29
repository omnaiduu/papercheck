import type { ReactNode } from "react"
import { Link } from "@tanstack/react-router"
import { CloudOffIcon, FileQuestionIcon } from "lucide-react"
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
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && (
          <div className="mt-1.5 max-w-[62ch] text-sm/6 text-muted-foreground">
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
        <div>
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

export function ErrorState({
  error,
  retry,
}: {
  error: Error
  retry: () => void
}) {
  return (
    <Page>
      <Empty role="alert" className="min-h-80">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <CloudOffIcon />
          </EmptyMedia>
          <EmptyTitle>This page could not be loaded</EmptyTitle>
          <EmptyDescription>{error.message}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent className="flex-row justify-center">
          <Button onClick={retry}>Try again</Button>
          <Button variant="outline" asChild>
            <Link to="/">All workflows</Link>
          </Button>
        </EmptyContent>
      </Empty>
    </Page>
  )
}
export function NotFoundState() {
  return (
    <Page>
      <Empty className="min-h-80">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <FileQuestionIcon />
          </EmptyMedia>
          <EmptyTitle>There is nothing here</EmptyTitle>
          <EmptyDescription>
            It may have been deleted, or the address may be wrong.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button variant="outline" asChild>
            <Link to="/">All workflows</Link>
          </Button>
        </EmptyContent>
      </Empty>
    </Page>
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
