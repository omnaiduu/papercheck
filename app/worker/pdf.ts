import { type PDFiumDocument, PDFiumLibrary } from "@hyzyla/pdfium"
import pdfiumWasm from "@hyzyla/pdfium/pdfium.wasm"
import jpeg from "jpeg-js"

/**
 * Turns papers that arrive by API or email into page images. The website does this in the browser.
 * Costs far more than the 10 ms a normal Worker request may use on the free plan: call it only inside the Durable Object.
 */

export type PageImage = { mime: string; bytes: Uint8Array }
export type PaperType =
  "application/pdf" | "image/jpeg" | "image/png" | "image/webp"

/** The message is plain and safe to show to people. */
export class PdfError extends Error {
  readonly code: "broken" | "password" | "too_many_pages" | "too_large"
  constructor(code: PdfError["code"], message: string) {
    super(message)
    this.name = "PdfError"
    this.code = code
  }
}

const MAX_PAGES = 20
const PAGE_WIDTH = 1240
const PHOTO_SIDE = 1800
const JPEG_QUALITY = 85
/** Very tall pages are drawn narrower so that one page never needs more than 32 MB. */
const MAX_PIXELS = 8_000_000
/** An isolate has 128 MB in total. PDFium is stopped before it can take the whole isolate down. */
const MAX_PDFIUM_MEMORY = 88 * 1024 * 1024
/** WebAssembly memory never shrinks, so an instance that grew past this is dropped after use. */
const KEEP_PDFIUM_MEMORY = 48 * 1024 * 1024
const BROKEN = "This file is damaged and cannot be opened."
const TOO_LARGE = "This file is too large or too detailed to open."

export function sniff(bytes: Uint8Array): PaperType | null {
  const starts = (at: number, ...values: number[]) =>
    values.every((v, i) => bytes[at + i] === v)
  if (starts(0, 0xff, 0xd8, 0xff)) return "image/jpeg"
  if (starts(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))
    return "image/png"
  if (starts(0, 0x52, 0x49, 0x46, 0x46) && starts(8, 0x57, 0x45, 0x42, 0x50))
    return "image/webp"
  // Like PDF readers, accept "%PDF-" anywhere in the first 1024 bytes.
  for (let i = 0; i < Math.min(bytes.length, 1024); i++)
    if (starts(i, 0x25, 0x50, 0x44, 0x46, 0x2d)) return "application/pdf"
  return null
}

type Pdfium = {
  library: PDFiumLibrary
  memory: () => number
  hitLimit: () => boolean
}
let shared: Promise<Pdfium> | undefined

async function startPdfium(): Promise<Pdfium> {
  let memory: WebAssembly.Memory | undefined
  let hitLimit = false
  const library = await PDFiumLibrary.init({
    instantiateWasm: (imports, done) => {
      const env = {
        ...(imports.env as Record<string, WebAssembly.ImportValue>),
      }
      const grow = env.emscripten_resize_heap as (size: number) => number
      env.emscripten_resize_heap = (size: number) => {
        if (size >>> 0 <= MAX_PDFIUM_MEMORY) return grow(size)
        hitLimit = true
        return 0
      }
      const instance = new WebAssembly.Instance(pdfiumWasm, { ...imports, env })
      memory = instance.exports.memory as WebAssembly.Memory
      done(instance, pdfiumWasm)
      return instance.exports
    },
  })
  return {
    library,
    memory: () => memory?.buffer.byteLength ?? 0,
    hitLimit: () => hitLimit,
  }
}

let queue: Promise<unknown> = Promise.resolve()
/** One file at a time: two large files together would not fit in memory. */
function withPdfium<T>(
  work: (library: PDFiumLibrary) => Promise<T>
): Promise<T> {
  const result = queue.then(async () => {
    const pdfium = await (shared ??= startPdfium())
    let keep = false
    try {
      const value = await work(pdfium.library)
      if (pdfium.hitLimit()) throw new PdfError("too_large", TOO_LARGE)
      keep = true
      return value
    } catch (error) {
      if (pdfium.hitLimit()) throw new PdfError("too_large", TOO_LARGE)
      if (!(error instanceof PdfError)) throw new PdfError("broken", BROKEN)
      keep = true
      throw error
    } finally {
      // After a crash inside PDFium its memory cannot be trusted: the next call starts a fresh one.
      if (!keep || pdfium.memory() > KEEP_PDFIUM_MEMORY) shared = undefined
    }
  })
  queue = result.catch(() => {})
  return result
}

async function open(
  library: PDFiumLibrary,
  bytes: Uint8Array
): Promise<PDFiumDocument> {
  try {
    return await library.loadDocument(bytes)
  } catch (error) {
    const message = error instanceof Error ? error.message : ""
    if (/password|security/i.test(message))
      throw new PdfError(
        "password",
        "This PDF is locked with a password. Send it without one."
      )
    if (/corrupted|could not be opened|Page not found/.test(message))
      throw new PdfError("broken", BROKEN)
    throw error
  }
}

/**
 * Plain JavaScript on purpose: it is faster than the MozJPEG WebAssembly build and needs 45 MB less memory.
 * It keeps full colour detail, so thin coloured text and stamps stay sharp.
 */
const toJpeg = (data: Uint8Array, width: number, height: number) =>
  new Uint8Array(jpeg.encode({ data, width, height }, JPEG_QUALITY).data)

/** Throws `PdfError`. A PDF with more than `maxPages` pages is refused, never cut: a missing page could hide a problem. */
export function pdfToImages(
  bytes: Uint8Array,
  opts: { maxPages?: number; width?: number } = {}
): Promise<PageImage[]> {
  return drawPages(
    bytes,
    opts.maxPages ?? MAX_PAGES,
    opts.width ?? PAGE_WIDTH,
    1
  )
}

function drawPages(
  bytes: Uint8Array,
  maxPages: number,
  width: number,
  orientation: number
): Promise<PageImage[]> {
  return withPdfium(async (library) => {
    if (sniff(bytes) !== "application/pdf") throw new PdfError("broken", BROKEN)
    const doc = await open(library, bytes)
    try {
      const count = doc.getPageCount()
      if (count < 1) throw new PdfError("broken", BROKEN)
      if (count > maxPages)
        throw new PdfError(
          "too_many_pages",
          `This PDF has ${count} pages. The limit is ${maxPages}.`
        )
      const images: PageImage[] = []
      for (let i = 0; i < count; i++) {
        const page = doc.getPage(i)
        const { originalWidth, originalHeight } = page.getOriginalSize()
        if (!(originalWidth > 0 && originalHeight > 0))
          throw new PdfError("broken", BROKEN)
        const ratio = originalHeight / originalWidth
        const w = Math.max(
          1,
          Math.round(Math.min(width, Math.sqrt(MAX_PIXELS / ratio)))
        )
        const h = Math.max(1, Math.min(Math.round(w * ratio), MAX_PIXELS))
        const image = await page.render({
          width: w,
          height: h,
          renderFormFields: true,
        })
        page.close()
        const upright = turn(image.data, w, h, orientation)
        images.push({
          mime: "image/jpeg",
          bytes: toJpeg(upright.data, upright.width, upright.height),
        })
      }
      return images
    } finally {
      doc.destroy()
    }
  })
}

/** Size, colour channels and EXIF orientation from the header of a JPEG. */
function jpegInfo(
  b: Uint8Array
): {
  width: number
  height: number
  channels: number
  orientation: number
} | null {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  let orientation = 1
  let at = 2
  while (at + 4 <= b.length) {
    if (b[at] !== 0xff) return null
    const marker = b[at + 1]
    if (marker === 0xff) {
      at++
      continue
    }
    const size = view.getUint16(at + 2)
    const body = at + 4
    const end = at + 2 + size
    if (size < 2 || end > b.length) return null
    if (marker === 0xe1 && size >= 16 && view.getUint32(body) === 0x45786966)
      orientation = exifOrientation(view, body + 6, end) ?? orientation
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      marker !== 0xc4 &&
      marker !== 0xc8 &&
      marker !== 0xcc
    ) {
      if (size < 8) return null
      const info = {
        height: view.getUint16(body + 1),
        width: view.getUint16(body + 3),
        channels: b[body + 5],
        orientation,
      }
      return info.width && info.height ? info : null
    }
    if (marker === 0xda) return null
    at = end
  }
  return null
}

function exifOrientation(
  view: DataView,
  tiff: number,
  end: number
): number | null {
  if (tiff + 8 > end) return null
  const little = view.getUint16(tiff) === 0x4949
  const entries = tiff + view.getUint32(tiff + 4, little)
  if (entries + 2 > end) return null
  const count = view.getUint16(entries, little)
  for (let i = 0; i < count; i++) {
    const at = entries + 2 + i * 12
    if (at + 12 > end) return null
    if (view.getUint16(at, little) !== 0x0112) continue
    const value = view.getUint16(at + 8, little)
    return value >= 1 && value <= 8 ? value : null
  }
  return null
}

/** Turns RGBA pixels stored with an EXIF orientation upright. Done here because PDFium needs 40 MB more to do it. */
function turn(
  data: Uint8Array,
  w: number,
  h: number,
  orientation: number
): { data: Uint8Array; width: number; height: number } {
  const sideways = orientation >= 5
  const width = sideways ? h : w
  const height = sideways ? w : h
  const last = w * h - 1
  // Where the first stored pixel goes, then the step for the next pixel in its row and for the next row.
  const paths: Record<number, [number, number, number]> = {
    2: [w - 1, -1, w],
    3: [last, -1, -w],
    4: [last - w + 1, 1, -w],
    5: [0, h, 1],
    6: [h - 1, h, -1],
    7: [last, -h, -1],
    8: [last - h + 1, -h, 1],
  }
  const path = paths[orientation]
  if (!path) return { data, width, height }
  const [start, nextInRow, nextRow] = path
  const from = new Uint32Array(data.buffer, data.byteOffset, w * h)
  const to = new Uint32Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0, at = start + y * nextRow; x < w; x++, at += nextInRow)
      to[at] = from[y * w + x]
  return { data: new Uint8Array(to.buffer), width, height }
}

/**
 * JPEG: turned upright by its EXIF tag, longest side at most 1800 px. PNG, WebP and CMYK JPEG are returned unchanged.
 * The photo is wrapped in a one-page PDF so that PDFium does the decoding and shrinking.
 */
export async function uprightAndResize(
  bytes: Uint8Array,
  mime: string
): Promise<PageImage> {
  if (mime !== "image/jpeg") return { mime, bytes }
  const info = jpegInfo(bytes)
  if (!info) throw new PdfError("broken", BROKEN)
  const { width, height, channels, orientation } = info
  const longest = Math.max(width, height)
  if (
    (orientation === 1 && longest <= PHOTO_SIDE) ||
    (channels !== 1 && channels !== 3)
  )
    return { mime, bytes }

  const scale = Math.min(1, PHOTO_SIDE / longest)
  const w = Math.max(1, Math.round(width * scale))
  const h = Math.max(1, Math.round(height * scale))
  const draw = `${w} 0 0 ${h} 0 0 cm /P Do`
  const head = `%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${w} ${h}]/Contents 4 0 R/Resources<</XObject<</P 5 0 R>>>>>>endobj
4 0 obj<</Length ${draw.length}>>stream
${draw}
endstream endobj
5 0 obj<</Type/XObject/Subtype/Image/Width ${width}/Height ${height}/BitsPerComponent 8/ColorSpace/${channels === 1 ? "DeviceGray" : "DeviceRGB"}/Filter/DCTDecode/Length ${bytes.length}>>stream
`
  const before = new TextEncoder().encode(head)
  const offsets = [1, 2, 3, 4, 5].map(
    (n) =>
      `${String(head.indexOf(`\n${n} 0 obj`) + 1).padStart(10, "0")} 00000 n \n`
  )
  const tail = "\nendstream endobj\n"
  const after = new TextEncoder().encode(
    `${tail}xref\n0 6\n0000000000 65535 f \n${offsets.join("")}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${before.length + bytes.length + tail.length}\n%%EOF`
  )
  const pdf = new Uint8Array(before.length + bytes.length + after.length)
  pdf.set(before)
  pdf.set(bytes, before.length)
  pdf.set(after, before.length + bytes.length)
  const [image] = await drawPages(pdf, 1, w, orientation)
  return image
}
