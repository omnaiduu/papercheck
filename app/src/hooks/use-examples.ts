/**
 * The example papers of the rule that is being written. They are test papers of a draft, so the draft is saved
 * quietly when the first one is added. A mark of "not_sure" means that the person has not said yet.
 * Nothing here asks the AI by itself: `find` and `check` run only when the person asks.
 */
import { useEffect, useRef, useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { documentOf, fieldsUsed } from "@shared/derive"
import type { AmountKind, Example } from "@shared/helper-types"
import type {
  TestCase,
  Verdict,
  Workflow,
  WorkflowDefinition,
} from "@shared/types"
import { useOwner } from "@/components/owner"
import { ApiFailure, api } from "@/lib/api"
import { MAX_PAGES, refusal, toPages } from "@/lib/papers"
import {
  examplesQuery,
  testsQuery,
  unfinished,
  workflowQuery,
  workflowsQuery,
} from "@/lib/queries"

export const MOST_EXAMPLES = 3
const LOOK_AGAIN = 1_500
const TOO_LONG = 600_000

/** A paper that is not on the server yet: on its way, refused, or waiting to be told what it is. */
export interface Coming {
  key: string
  name: string
  state: "adding" | "error" | "kind"
  error?: string
  file?: File
}

/** Whether everything that this rule looks at was read on this paper. */
export const covers = (def: WorkflowDefinition, { readings }: Example) =>
  fieldsUsed(def).every(
    ({ name }) =>
      name in readings.cells ||
      name in readings.tables ||
      readings.missingDocuments.includes(documentOf(name))
  )

const stillReading = (tests: TestCase[]) =>
  tests.some((t) => t.lastRun && unfinished(t.lastRun))

export function useExamples(workflow: Workflow | undefined) {
  const client = useQueryClient()
  const { report } = useOwner()
  const [id, setId] = useState(workflow?.id)
  const stored = useRef(
    workflow && {
      id: workflow.id,
      rule: JSON.stringify(workflow.definition),
    }
  )
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => void (alive.current = false)
  }, [])

  const [coming, setComing] = useState<Coming[]>([])
  const [pictures, setPictures] = useState<Record<string, string>>({})
  const [doing, setDoing] = useState<"find" | "check" | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  /** Whether the amounts were looked for since the page opened. */
  const [looked, setLooked] = useState(false)
  const [added, setAdded] = useState(false)

  const list = useQuery({ ...testsQuery(id ?? ""), enabled: Boolean(id) })
  const tests = id ? (list.data ?? []) : []
  const reading = stillReading(tests)
  const read = useQuery({
    ...examplesQuery(id ?? ""),
    enabled: Boolean(id) && tests.length > 0,
  })
  const marks = new Map(tests.map((t) => [t.id, t.expected]))
  // Only papers that are still there, each with the mark as it is now
  const examples = (read.data ?? []).flatMap((x) => {
    const expected = marks.get(x.testId)
    return expected ? [{ ...x, expected }] : []
  })

  const readAgain = () =>
    id
      ? client.invalidateQueries({ queryKey: examplesQuery(id).queryKey })
      : undefined
  const listAgain = (of: string) =>
    client.invalidateQueries({ queryKey: testsQuery(of).queryKey })
  // Also when the page was opened while papers were being read
  const wasReading = useRef(reading)
  useEffect(() => {
    if (wasReading.current && !reading && id)
      void client.invalidateQueries({ queryKey: examplesQuery(id).queryKey })
    wasReading.current = reading
  }, [reading, id, client])

  /** Saves the rule as a draft, or brings the draft up to date. Papers are read with the rule that is stored. */
  const store = (definition: WorkflowDefinition): Promise<string> => {
    const next = queue.current
      .catch(() => {})
      .then(async () => {
        const rule = JSON.stringify(definition)
        const now = stored.current
        if (now?.rule === rule) return now.id
        const saved = now
          ? await api.updateWorkflow(now.id, definition)
          : await api.createWorkflow(definition)
        stored.current = { id: saved.id, rule }
        client.setQueryData(workflowQuery(saved.id).queryKey, saved)
        void client.invalidateQueries({ queryKey: workflowsQuery.queryKey })
        setId(saved.id)
        return saved.id
      })
    queue.current = next
    return next
  }

  const change = (key: string, to: Partial<Coming>) =>
    setComing((all) => all.map((c) => (c.key === key ? { ...c, ...to } : c)))
  const drop = (key: string) =>
    setComing((all) => all.filter((c) => c.key !== key))

  async function upload(
    paper: { key: string; name: string; file: File },
    document: string | null,
    definition: WorkflowDefinition
  ) {
    try {
      const of = await store(definition)
      const test = await api.addTest(of, paper.name, "not_sure", [
        { file: paper.file, document },
      ])
      setPictures((all) => ({
        ...all,
        [test.id]: URL.createObjectURL(paper.file),
      }))
      setAdded(true)
      await listAgain(of)
      drop(paper.key)
    } catch (error) {
      if (error instanceof ApiFailure && error.status === 401) report(error)
      change(paper.key, { state: "error", error: (error as Error).message })
    }
  }

  const count = tests.length + coming.filter((c) => c.state !== "error").length
  const adding = useRef(false)
  async function add(files: File[], definition: WorkflowDefinition) {
    if (adding.current || !files.length) return
    adding.current = true
    // What did not work last time is not news any more
    setComing((all) => all.filter((c) => c.state !== "error"))
    setProblem(null)
    const room = MOST_EXAMPLES - count
    if (files.length > room)
      setProblem(
        "Only three example papers can be used here. The others were left out."
      )
    const chosen = files.slice(0, Math.max(0, room)).map((file) => ({
      key: crypto.randomUUID(),
      name: file.name,
      file,
    }))
    setComing((all) => [
      ...all,
      ...chosen.map((c): Coming => ({ ...c, state: "adding" })),
    ])
    for (const paper of chosen) {
      try {
        const refused = refusal(paper.file)
        if (refused) throw new Error(refused)
        const [page, ...more] = await toPages(paper.file, MAX_PAGES)
        if (more.length)
          throw new Error(
            `${paper.name} has more than one page. Use papers of one page.`
          )
        const ready = { ...paper, file: page! }
        // With several kinds of paper the person says which this is
        if (definition.documents.length > 1)
          change(paper.key, { state: "kind", file: page })
        else
          await upload(ready, definition.documents[0]?.key ?? null, definition)
      } catch (error) {
        change(paper.key, { state: "error", error: (error as Error).message })
      }
    }
    adding.current = false
  }

  const sayKind = (
    paper: Coming,
    document: string,
    definition: WorkflowDefinition
  ) => {
    change(paper.key, { state: "adding" })
    void upload(
      { key: paper.key, name: paper.name, file: paper.file! },
      document,
      definition
    )
  }

  const mark = async (testId: string, expected: Verdict) => {
    if (!id) return
    const key = testsQuery(id).queryKey
    // A list that is on its way was asked for before this mark, and would take it off the screen
    await client.cancelQueries({ queryKey: key })
    client.setQueryData(key, (all) =>
      all?.map((t) => (t.id === testId ? { ...t, expected } : t))
    )
    await api.setExpected(testId, expected).catch(report)
    await listAgain(id)
  }

  const remove = async (testId: string) => {
    if (!id) return
    setProblem(null)
    await api.deleteTest(testId).then(() => listAgain(id), report)
  }

  /** Until no paper is being read. */
  async function whenRead(of: string) {
    const until = Date.now() + TOO_LONG
    for (;;) {
      const all = await client.query({ ...testsQuery(of), staleTime: 0 })
      if (!stillReading(all)) return all
      if (!alive.current || Date.now() > until)
        throw new Error(
          "Reading takes longer than usual. Come back to this draft later."
        )
      await new Promise((done) => setTimeout(done, LOOK_AGAIN))
    }
  }

  async function run(definition: WorkflowDefinition, alsoRead?: true) {
    const of = await store(definition)
    if (alsoRead) await api.lookAtExamples(of)
    await api.runTests(of, alsoRead)
    const all = await whenRead(of)
    const fresh = await client.query({ ...examplesQuery(of), staleTime: 0 })
    if (all.some((t) => t.lastRun?.status === "failed"))
      throw new Error("Not every paper could be read. Try again.")
    return fresh
  }

  const working = useRef(false)
  /** One at a time, also for two clicks in one tick: each asks the AI. */
  async function work<T>(
    what: "find" | "check",
    task: () => Promise<T>
  ): Promise<T | null> {
    if (working.current) return null
    working.current = true
    setDoing(what)
    setProblem(null)
    try {
      return await task()
    } catch (error) {
      if (error instanceof ApiFailure && error.status === 401) report(error)
      setProblem((error as Error).message)
      return null
    } finally {
      working.current = false
      setDoing(null)
    }
  }

  const telling = useRef(false)
  /** The person says what an amount is. One at a time: a second press would say the same. */
  const setKind = async (field: string, kind: AmountKind) => {
    if (!id || telling.current) return
    telling.current = true
    await api.setKind(id, field, kind).catch(async (error: Error) => {
      report(error)
      // A paper may be gone, removed in another tab
      await listAgain(id)
    })
    await readAgain()
    telling.current = false
  }

  return {
    id,
    tests,
    coming,
    pictures,
    examples,
    /** False until the server has said what was read, so that nothing flashes as "not read". */
    ready: !id || (list.isSuccess && (!tests.length || read.isSuccess)),
    doing,
    reading,
    problem,
    looked,
    added,
    count,
    store,
    add,
    sayKind,
    drop,
    mark,
    remove,
    find: (definition: WorkflowDefinition) =>
      work("find", async () => {
        await run(definition, true)
        setLooked(true)
      }),
    /** The last check: the papers are read as real ones will be. Gives what was read, or null when it failed. */
    check: (definition: WorkflowDefinition) =>
      work("check", () => run(definition)),
    /** After a last check that did not agree, the amounts are gone and may be looked for again. */
    lookAgain: () => setLooked(false),
    setKind,
  }
}
export type Examples = ReturnType<typeof useExamples>
