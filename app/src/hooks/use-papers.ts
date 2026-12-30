/**
 * The papers of the conversation. They are test papers of a workflow, so a draft is made when the first one arrives.
 * Nothing here asks the AI.
 */
import { useRef, useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { NO_RULE } from "@shared/chat-types"
import type { Workflow } from "@shared/types"
import { useOwner } from "@/components/owner"
import { ApiFailure, api } from "@/lib/api"
import { refusal, toPages } from "@/lib/papers"
import { testsQuery } from "@/lib/queries"

export const MOST_PAPERS = 5
export const MOST_PAGES = 8

/** A paper that is not on the server yet: on its way, or refused. */
export interface Coming {
  key: string
  name: string
  error?: string
}

export function usePapers(workflow: Workflow | undefined) {
  const client = useQueryClient()
  const { report } = useOwner()
  const [id, setId] = useState(workflow?.id)
  const known = useRef(workflow?.id)
  const queue = useRef<Promise<unknown>>(Promise.resolve(null))
  const [coming, setComing] = useState<Coming[]>([])
  const [pictures, setPictures] = useState<Record<string, string>>({})
  /** Added and not yet sent with a message. */
  const [pending, setPending] = useState<string[]>([])
  const [problem, setProblem] = useState<string | null>(null)

  const list = useQuery({ ...testsQuery(id ?? ""), enabled: Boolean(id) })
  const tests = id ? (list.data ?? []) : []
  const listAgain = (of: string) =>
    client.invalidateQueries({ queryKey: testsQuery(of).queryKey })

  const making = useRef<Promise<string> | null>(null)
  /** The workflow of this conversation: the server wants one before the first message or paper. */
  function draft(): Promise<string> {
    if (known.current) return Promise.resolve(known.current)
    making.current ??= api.createWorkflow(NO_RULE).then(
      ({ id }) => {
        known.current = id
        setId(id)
        return id
      },
      (error: unknown) => {
        making.current = null
        throw error
      }
    )
    return making.current
  }

  /** The id of the paper, or null when it was refused. */
  async function upload(
    file: File,
    key: string,
    document: string | null
  ): Promise<string | null> {
    try {
      const refused = refusal(file)
      if (refused) throw new Error(refused)
      // Uploads go one after the other, so the list holds all that came before
      const there = known.current
        ? (client.getQueryData(testsQuery(known.current).queryKey) ?? [])
        : []
      const pages = there.reduce((n, t) => n + (t.pages ?? t.files.length), 0)
      if (there.length >= MOST_PAPERS || pages >= MOST_PAGES)
        throw new Error(
          `${file.name} was left out: a conversation takes ${MOST_PAPERS} papers and ${MOST_PAGES} pages at most.`
        )
      const images = await toPages(file, MOST_PAGES - pages)
      // A PDF goes as it is: the server draws its pages. A picture goes upright and small enough
      const pdf = /\.pdf$/i.test(file.name)
      const of = await draft()
      const test = await api.addTest(
        of,
        file.name,
        "not_sure",
        (pdf ? [file] : images).map((image) => ({ file: image, document }))
      )
      setPictures((all) => ({
        ...all,
        [test.id]: URL.createObjectURL(images[0]!),
      }))
      await listAgain(of)
      setPending((all) => [...all, test.id])
      setComing((all) => all.filter((c) => c.key !== key))
      return test.id
    } catch (error) {
      if (error instanceof ApiFailure && error.status === 401) report(error)
      setComing((all) =>
        all.map((c) =>
          c.key === key ? { ...c, error: (error as Error).message } : c
        )
      )
      return null
    }
  }

  /**
   * `document` is the only kind of paper of the rule, or null: the server sorts them then. Gives the papers that
   * are on the server.
   */
  async function add(files: File[], document: string | null) {
    if (files.length) setProblem(null)
    // What did not work last time is not news any more
    if (files.length) setComing((all) => all.filter((c) => !c.error))
    const added = files.map((file) => {
      const key = crypto.randomUUID()
      setComing((all) => [...all, { key, name: file.name }])
      // One after the other: the room that is left depends on the one before
      const next = queue.current.then(() => upload(file, key, document))
      queue.current = next
      return next
    })
    return (await Promise.all(added)).filter((id) => id !== null)
  }

  const remove = async (testId: string) => {
    if (!id) return
    setProblem(null)
    setPending((all) => all.filter((p) => p !== testId))
    await api.deleteTest(testId).then(() => listAgain(id), report)
  }

  return {
    id,
    tests,
    coming,
    pictures,
    pending,
    problem,
    uploading: coming.some((c) => !c.error),
    draft,
    add,
    remove,
    drop: (key: string) => setComing((all) => all.filter((c) => c.key !== key)),
    sent: (ids: string[]) =>
      setPending((all) => all.filter((p) => !ids.includes(p))),
  }
}
export type Papers = ReturnType<typeof usePapers>
