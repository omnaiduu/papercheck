/** Papers people send: checking them, keeping them in R2 and turning them into page images. */
import { eq, inArray, sql } from "drizzle-orm"
import type { SQLiteColumn } from "drizzle-orm/sqlite-core"
import { eachIn, listed, orm, statement } from "./orm"
import { files, run_files, test_cases, trash } from "./schema"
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
      const start = new Uint8Array(await file.slice(0, 1024).arrayBuffer())
      const mime = sniff(start)
      if (!mime) throw wrongType(name, start)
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
/** Says what to send instead. HEIC is what an iPhone takes, and Outlook may pack everything into one file of its own. */
function wrongType(name: string, start: Uint8Array): Refusal {
  const head = Buffer.from(start.slice(0, 12))
  if (/^ftyp(hei|hev|mif1|msf1|avif)/.test(head.toString("latin1", 4)))
    return new Refusal(
      415,
      "heic",
      `"${name}" is a photo in the HEIC format, which cannot be read here. Send it as JPG or PDF.`
    )
  if (head.toString("hex", 0, 4) === "789f3e22")
    return new Refusal(
      415,
      "outlook",
      `Outlook packed the papers into "${name}", which cannot be opened here. Send them as PDF, or write the email in HTML format.`
    )
  return new Refusal(
    415,
    "wrong_type",
    `"${name}" is not a PDF, JPG, PNG or WebP file. Send it as PDF or JPG.`
  )
}
/** The hash of each paper when all of them are samples, else null. */
export async function hashSamples(papers: Paper[]): Promise<string[] | null> {
  const hashes: string[] = []
  for (const { file } of papers) {
    const hash = await sha256(await file.arrayBuffer())
    if (!SAMPLES.has(hash)) return null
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
  const stored = papers.map((p) => ({ ...p, id: nanoid() }))
  try {
    // One after the other, so that only one file is in memory twice
    for (const { id, name, mime, file } of stored) {
      const bytes = await file.arrayBuffer()
      // The row comes first: what the database knows is found again and deleted, whatever happens now
      await orm(env)
        .insert(files)
        .values({
          id,
          sha256: await sha256(bytes),
          name,
          mime,
          size: bytes.byteLength,
          created_at: now(),
        })
        .run()
      await env.FILES.put(originalKey(id), bytes)
    }
  } catch (error) {
    await dropPapers(
      env,
      stored.map((f) => f.id)
    )
    throw error
  }
  return stored.map(({ id, name, document }) => ({ id, name, document }))
}

/** For a paper that is its own only page image, so nothing has to be drawn. */
export async function storeAsPage(env: Env, id: string, image: Image) {
  await env.FILES.put(pageKey(id, 1), image.bytes, {
    httpMetadata: { contentType: image.mime },
  })
  await orm(env).update(files).set({ pages: 1 }).where(eq(files.id, id)).run()
}

/** No run and no test uses the file with this id. */
export const unused = (id: SQLiteColumn) =>
  sql`NOT EXISTS (SELECT 1 FROM ${run_files} WHERE ${run_files.file_id} = ${id})
    AND NOT EXISTS (SELECT 1 FROM ${test_cases}, ${eachIn(test_cases.files)} f WHERE f.value ->> 'id' = ${id})`
/** Deletes papers that no run and no test uses any more. */
export async function dropPapers(env: Env, ids: string[]): Promise<void> {
  const db = orm(env)
  await db.batch([
    statement(
      env,
      sql`INSERT OR IGNORE INTO ${trash} SELECT ${files.id} FROM ${files} WHERE ${inArray(files.id, listed(ids))} AND ${unused(files.id)}`
    ),
    statement(
      env,
      sql`DELETE FROM ${files} WHERE ${files.id} IN (SELECT ${trash.id} FROM ${trash})`
    ),
  ])
  await emptyTrash(env)
}
/** Each has its own file and up to 20 page images, and R2 deletes 1,000 in one go. */
const AT_ONCE = 40
/** What R2 did not delete stays in the list for the next time. */
export async function emptyTrash(env: Env): Promise<void> {
  for (let round = 0; round < 10; round++) {
    const results = await orm(env).select().from(trash).limit(AT_ONCE).all()
    if (!results.length) return
    const ids = results.map((f) => f.id)
    // Not from the number of pages: a crash may have stored pages before they were counted
    await env.FILES.delete(
      ids.flatMap((id) => [
        originalKey(id),
        ...Array.from({ length: MAX_PAGES }, (_, i) => pageKey(id, i + 1)),
      ])
    )
    await orm(env)
      .delete(trash)
      .where(inArray(trash.id, listed(ids)))
      .run()
  }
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
  const saved = await orm(env)
    .update(files)
    .set({ pages: pages.length })
    .where(eq(files.id, file.id))
    .run()
  if (!saved.meta.changes) {
    // Deleted while it was drawn
    await orm(env)
      .insert(trash)
      .values({ id: file.id })
      .onConflictDoNothing()
      .run()
    await emptyTrash(env)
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
