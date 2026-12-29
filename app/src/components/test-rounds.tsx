import { Suspense, lazy, useState } from "react"
import type { TestRound } from "@shared/types"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { ago, fullDate } from "@/lib/format"
import { cn } from "@/lib/utils"

const StackedChart = lazy(() => import("@/components/stacked-chart"))

/** One or two rounds say more as plain numbers than as a chart. */
const ROUNDS_FOR_CHART = 3
const series = [
  { key: "right", label: "Right", color: "var(--fill-pass)" },
  { key: "unsure", label: "Not sure", color: "var(--fill-unsure)" },
  { key: "wrong", label: "Wrong", color: "var(--fill-problem)" },
  { key: "failed", label: "Stopped", color: "var(--fill-failed)", rare: true },
] as const

/** How the tests came out each time that all of them were run. */
export function TestRounds({
  rounds,
  className,
  chartClassName,
}: {
  rounds: TestRound[]
  className?: string
  chartClassName?: string
}) {
  const [asTable, setAsTable] = useState(false)
  if (rounds.length === 0) return null
  const chart = rounds.length >= ROUNDS_FOR_CHART
  return (
    <section aria-label="Last rounds" className={className}>
      <div className="flex min-h-7 items-center justify-between gap-3">
        <h3 className="text-sm text-muted-foreground">
          {rounds.length === 1
            ? "Last time all tests ran"
            : "Each time all tests ran"}
        </h3>
        {chart && (
          <Button
            variant="ghost"
            size="sm"
            className="-mr-2 text-muted-foreground"
            onClick={() => setAsTable(!asTable)}
          >
            {asTable ? "Show as chart" : "Show as table"}
          </Button>
        )}
      </div>
      {chart ? (
        <Suspense
          fallback={<Skeleton className={cn("mt-3 h-60", chartClassName)} />}
        >
          <StackedChart
            title="Round"
            rows={rounds.map(({ at, version, ...counts }) => ({
              key: at,
              short: `v${version}`,
              long: `Version ${version}, ${fullDate(at)}`,
              values: counts,
            }))}
            series={[...series]}
            asTable={asTable}
            className={chartClassName}
          />
        </Suspense>
      ) : (
        <ul className="mt-1.5 grid gap-1.5 text-sm/6">
          {rounds.toReversed().map((r) => (
            <li
              key={r.at}
              className="flex flex-wrap justify-between gap-x-4 tabular-nums"
            >
              <span>
                {series
                  .filter((s) => s.key === "right" || r[s.key] > 0)
                  .map((s) => `${r[s.key]} ${s.label.toLowerCase()}`)
                  .join(", ")}
              </span>
              <span className="text-muted-foreground">
                Version {r.version}, {ago(r.at)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
