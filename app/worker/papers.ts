/** Papers people send: checking them, keeping them in R2 and turning them into page images. */
import type { Context } from "hono"
import type { WorkflowDefinition } from "../shared/types"
import { sha256 } from "./auth"
import { now, type RunFileRow } from "./db"
import { invalid, Refusal } from "./errors"
import { nanoid } from "nanoid"
import type { Image } from "./model"
import { PdfError, pdfToImages, sniff, uprightAndResize } from "./pdf"
import { SAMPLES } from "./samples"

const MAX_FILES = 10
export const MAX_PAGES = 20
const MAX_BYTES = 10 * 1024 * 1024

export interface Paper {
  name: string
  /** Document key, or null when nobody said what it is. */
  document: string | null
  file: Blob
}
interface CheckedPaper extends Paper {
  mime: string
}
export interface StoredPaper {
  id: string
  name: string
  document: string | null
}

const originalKey = (id: string) => `papers/${id}`
const pageKey = (id: string, page: number) => `pages/${id}/${page}`

/** Goes by the first bytes, never by the name or the type that was claimed. */
export async function checkPapers(
  def: WorkflowDefinition,
  papers: Paper[]
): Promise<CheckedPaper[]> {
  if (!papers.length)
    throw new Refusal(400, "no_files", "Send at least one paper.")
  if (papers.length > MAX_FILES)
    throw new Refusal(
      413,
      "too_many_files",
      `Send at most ${MAX_FILES} files at once.`
    )
  const only = def.documents.length === 1 ? def.documents[0].key : null
  return Promise.all(
    papers.map(async ({ file, ...paper }) => {
      const name = cleanName(paper.name)
      if (file.size > MAX_BYTES)
        throw new Refusal(413, "too_large", `"${name}" is larger than 10 MB.`)
      const mime = sniff(
        new Uint8Array(await file.slice(0, 1024).arrayBuffer())
      )
      if (!mime)
        throw new Refusal(
          415,
          "wrong_type",
          `"${name}" is not a PDF, JPG, PNG or WebP file.`
        )
      if (
        paper.document !== null &&
        !def.documents.some((d) => d.key === paper.document)
      )
        throw invalid(
          `This workflow has no paper called "${cleanName(paper.document)}".`
        )
      return { name, mime, file, document: paper.document ?? only }
    })
  )
}
/** The hash of each paper. Refuses every paper that is not a sample. */
export async function hashSamples(papers: Paper[]): Promise<string[]> {
  const hashes: string[] = []
  for (const { file } of papers) {
    const hash = await sha256(await file.arrayBuffer())
    if (!SAMPLES.has(hash))
      throw new Refusal(
        403,
        "samples_only",
        "Visitors can check only the sample papers. Sign in as the owner to check others."
      )
    hashes.push(hash)
  }
  return hashes
}
const cleanName = (name: string) =>
  name.replace(/\p{C}/gu, " ").trim().slice(0, 150) || "paper"

export async function storePapers(
  env: Env,
  papers: CheckedPaper[]
): Promise<StoredPaper[]> {
  const stored: StoredPaper[] = []
  const rows: object[] = []
  try {
    // One after the other, so that only one file is in memory twice
    for (const { name, mime, document, file } of papers) {
      const id = nanoid()
      const bytes = await file.arrayBuffer()
      stored.push({ id, name, document })
      rows.push({
        id,
        sha256: await sha256(bytes),
        name,
        mime,
        size: bytes.byteLength,
      })
      await env.FILES.put(originalKey(id), bytes)
    }
    await env.DB.prepare(
      `INSERT INTO files (id, sha256, name, mime, size, created_at)
     SELECT value ->> 'id', value ->> 'sha256', value ->> 'name', value ->> 'mime', value ->> 'size', ?2 FROM json_each(?1)`
    )
      .bind(JSON.stringify(rows), now())
      .run()
  } catch (error) {
    // No row knows these papers, so nothing else would ever delete them
    await env.FILES.delete(stored.map((f) => originalKey(f.id)))
    throw error
  }
  return stored
}

/** Deletes papers that no run and no test uses any more. */
export async function dropPapers(env: Env, ids: string[]): Promise<void> {
  const { results } = await env.DB.prepare(
    `DELETE FROM files WHERE id IN (SELECT value FROM json_each(?))
       AND NOT EXISTS (SELECT 1 FROM run_files WHERE file_id = files.id)
       AND NOT EXISTS (SELECT 1 FROM test_cases t, json_each(t.files) f WHERE f.value ->> 'id' = files.id)
     RETURNING id, pages`
  )
    .bind(JSON.stringify(ids))
    .all<{ id: string; pages: number | null }>()
  const keys = results.flatMap(({ id, pages }) => [
    originalKey(id),
    ...Array.from({ length: pages ?? 0 }, (_, i) => pageKey(id, i + 1)),
  ])
  for (let i = 0; i < keys.length; i += 1000)
    await env.FILES.delete(keys.slice(i, i + 1000))
}

/** Slow: only for the Durable Object. Gives the number of pages. Throws `PdfError`. */
export async function makePages(env: Env, file: RunFileRow): Promise<number> {
  const original = await env.FILES.get(originalKey(file.id))
  if (!original) throw new Error(`paper ${file.id} is not in storage`)
  const bytes = new Uint8Array(await original.arrayBuffer())
  const pages = await draw(file, bytes)
  for (const [i, page] of pages.entries())
    await env.FILES.put(pageKey(file.id, i + 1), page.bytes, {
      httpMetadata: { contentType: page.mime },
    })
  const saved = await env.DB.prepare("UPDATE files SET pages = ? WHERE id = ?")
    .bind(pages.length, file.id)
    .run()
  if (!saved.meta.changes) {
    // Deleted while it was drawn
    await env.FILES.delete(pages.map((_, i) => pageKey(file.id, i + 1)))
    throw new Error(`paper ${file.id} was deleted`)
  }
  return pages.length
}
async function draw(
  { name, mime }: RunFileRow,
  bytes: Uint8Array
): Promise<Image[]> {
  try {
    return mime === "application/pdf"
      ? await pdfToImages(bytes, { maxPages: MAX_PAGES })
      : [await uprightAndResize(bytes, mime)]
  } catch (error) {
    throw error instanceof PdfError
      ? new PdfError(error.code, `"${name}": ${error.message}`)
      : error
  }
}

export async function readPageImage(
  env: Env,
  id: string,
  page: number
): Promise<Image> {
  const object = await env.FILES.get(pageKey(id, page))
  if (!object) throw new Error(`page ${page} of paper ${id} is not in storage`)
  return {
    mime: object.httpMetadata!.contentType!,
    bytes: new Uint8Array(await object.arrayBuffer()),
  }
}

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"]
export async function servePage(
  env: Env,
  id: string,
  page: string
): Promise<Response> {
  const object =
    /^[\w-]{10,40}$/.test(id) && /^\d{1,2}$/.test(page)
      ? await env.FILES.get(pageKey(id, Number(page)))
      : null
  const type = object?.httpMetadata?.contentType ?? ""
  if (!object || !IMAGE_TYPES.includes(type))
    throw new Refusal(404, "not_found", "This page does not exist.")
  return new Response(object.body, {
    headers: {
      "Content-Type": type,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cache-Control": "private, max-age=3600",
    },
  })
}

// ---------------------------------------------------------------- multipart
/** A form is held in memory twice while it is taken apart, and a Worker has 128 MB. */
const MAX_FORM = 40 * 1024 * 1024
export interface Upload {
  body: ReadableStream<Uint8Array>
  type: string
}
export function uploadOf(c: Context): Upload {
  if (Number(c.req.header("Content-Length") ?? 0) > MAX_FORM) throw tooLarge()
  return {
    body: c.req.raw.body ?? new Blob([]).stream(),
    type: c.req.header("Content-Type") ?? "",
  }
}
const tooLarge = () =>
  new Refusal(
    413,
    "too_large",
    "These files are too large together. Send at most 40 MB at once."
  )
export async function readForm({ body, type }: Upload): Promise<FormData> {
  let size = 0
  const counted = body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, out) {
        size += chunk.byteLength
        // Not every request says how large it is
        if (size > MAX_FORM) throw tooLarge()
        out.enqueue(chunk)
      },
    })
  )
  return new Response(counted, { headers: { "Content-Type": type } })
    .formData()
    .catch(() => {
      if (size > MAX_FORM) throw tooLarge()
      throw new Refusal(
        400,
        "bad_request",
        "Send the papers as multipart form data."
      )
    })
}
export function papersOf(form: FormData): Paper[] {
  const files = form.getAll("files[]")
  const list = form.get("documents")
  let documents: unknown = files.map(() => null)
  if (typeof list === "string")
    try {
      documents = JSON.parse(list)
    } catch {
      documents = null
    }
  if (
    !Array.isArray(documents) ||
    documents.length !== files.length ||
    !documents.every((d) => d === null || typeof d === "string")
  )
    throw new Refusal(
      400,
      "bad_request",
      "'documents' must be a JSON list with one paper name or null for each file."
    )
  return files.map((file, i) => {
    if (typeof file === "string")
      throw new Refusal(400, "bad_request", "'files[]' must hold files.")
    return {
      file,
      name: file.name,
      document: (documents as (string | null)[])[i],
    }
  })
}
