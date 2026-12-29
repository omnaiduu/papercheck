import { ArrowRightIcon } from "lucide-react"
import type { Workflow } from "@shared/types"
import { Spinner } from "@/components/ui/spinner"
import { useStartSample } from "@/hooks/use-start-sample"
import { plural } from "@/lib/format"
import { samplesFor } from "@/lib/samples"

/** Invented papers for the demo rules. Choosing one checks it straight away, always as a test. */
export function Samples({ workflow }: { workflow: Workflow }) {
  const start = useStartSample(workflow.id)
  return (
    <ul className="grid gap-3 sm:grid-cols-2" aria-busy={start.isPending}>
      {samplesFor(workflow).map((sample) => (
        <li key={sample.name}>
          <button
            type="button"
            disabled={start.isPending}
            onClick={() => void start.run(sample)}
            className="group flex h-full w-full flex-col overflow-hidden rounded-xl border bg-card text-left text-sm transition-colors outline-none hover:border-foreground/25 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
          >
            <span className="flex h-36 w-full gap-px overflow-hidden border-b">
              {sample.files.map((f) => (
                <img
                  key={f.name}
                  src={`/samples/${f.name}`}
                  alt=""
                  className="min-w-0 flex-1 object-cover object-top paper"
                />
              ))}
            </span>
            <span className="flex w-full flex-1 items-center gap-3 px-3.5 py-3">
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{sample.name}</span>
                <span className="text-xs text-muted-foreground">
                  {plural(sample.files.length, "paper")}
                </span>
              </span>
              {start.isPending ? (
                <Spinner />
              ) : (
                <ArrowRightIcon
                  className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
                  aria-hidden
                />
              )}
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}
