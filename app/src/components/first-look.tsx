/** The top of the home page for visitors: what the app does, shown with one real sample. */
import { Link } from "@tanstack/react-router"
import type { WorkflowSummary } from "@shared/types"
import { Panel } from "@/components/page"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { VerdictBadge } from "@/components/verdict"
import { useStartSample } from "@/hooks/use-start-sample"
import { firstSample, type Sample } from "@/lib/samples"

/** What the app says about the first sample. A test compares it with the engine. */
export const SHOWN = {
  read: [
    ["Rent per month", "33,500"],
    ["Security deposit", "67,500"],
  ],
  reason: "Security deposit is 67,500, more than 2 × rent per month (67,000).",
}

export function FirstLook({ workflows }: { workflows: WorkflowSummary[] }) {
  const first = firstSample(workflows)
  return (
    <>
      <header className="max-w-2xl">
        <h1 className="text-3xl font-semibold tracking-tight">
          Write a rule. Send a paper. See if it passes.
        </h1>
        <p className="mt-3 text-base/7 text-muted-foreground">
          AI reads the paper. Ordinary code checks your rule and decides: Pass,
          Problem or Not sure. You always see why.
        </p>
        <div className="mt-6 flex flex-wrap gap-2.5">
          {first && <TrySample {...first} />}
          <Button size="lg" variant={first ? "outline" : "default"} asChild>
            <Link to="/workflows/new">Write your own rule</Link>
          </Button>
        </div>
        <p className="mt-4 text-sm text-muted-foreground">
          No login needed. This is a demo on a free plan. Papers are deleted
          after 24 hours.
        </p>
        <p className="mt-2 text-sm text-muted-foreground">
          Pass means that your rule held on what the AI read. The AI can misread
          a paper, so look yourself before you pay or sign. It cannot tell if a
          paper is real, already paid or sent before.
        </p>
      </header>
      {first && <Example {...first} />}
    </>
  )
}

type First = { workflow: WorkflowSummary; sample: Sample }

function TrySample({ workflow, sample }: First) {
  const start = useStartSample(workflow.id)
  return (
    <Button
      size="lg"
      disabled={start.isPending}
      onClick={() => void start.run(sample)}
    >
      {start.isPending && <Spinner />}
      Try a sample
    </Button>
  )
}

const Example = ({ workflow, sample }: First) => (
  <section aria-label="Example" className="mt-9">
    <Panel className="grid divide-y overflow-hidden lg:grid-cols-3 lg:divide-x lg:divide-y-0">
      <Part title="1. You write a rule">
        <p>{workflow.sentence}</p>
      </Part>
      <Part title="2. AI reads the paper">
        <div className="flex gap-4">
          <img
            src={`/samples/${sample.files[0]!.name}`}
            alt="The sample rental agreement"
            className="h-24 w-19 shrink-0 rounded-md border object-cover object-top paper"
          />
          <dl className="grid flex-1 content-start gap-1.5">
            {SHOWN.read.map(([name, value]) => (
              <div key={name} className="flex justify-between gap-3">
                <dt className="text-muted-foreground">{name}</dt>
                <dd className="tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </Part>
      <Part title="3. Code decides, and says why">
        <VerdictBadge verdict={sample.expected} />
        <p className="mt-2.5">{SHOWN.reason}</p>
      </Part>
    </Panel>
  </section>
)

const Part = ({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) => (
  <div className="p-4 text-sm/6 sm:p-5">
    <h2 className="mb-2.5 font-medium">{title}</h2>
    {children}
  </div>
)
