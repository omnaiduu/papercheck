/** Turns whatever a person drops into upright page images. */
export const MAX_FILES = 10
export const MAX_PAGES = 20
export const MAX_BYTES = 10 * 1024 * 1024
export const ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp"
const PAGE_WIDTH = 1240
const LONGEST_SIDE = 1754
/** An upright photo within these limits is sent byte for byte. */
const FINE_SIDE = 1800
const FINE_BYTES = 2 * 1024 * 1024

export class PaperError extends Error {}

const isPdf = (file: File) =>
  file.type === "application/pdf" || /\.pdf$/i.test(file.name)
const isImage = (file: File) =>
  /^image\/(jpeg|png|webp)$/.test(file.type) ||
  /\.(jpe?g|png|webp)$/i.test(file.name)

const text = (bytes: Uint8Array, start: number, length: number) =>
  String.fromCharCode(...bytes.subarray(start, start + length))

/** The direction a camera wrote into a JPEG: 1 is upright, or nothing was written. */
function jpegDirection(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let at = 2
  while (
    at + 4 <= bytes.length &&
    bytes[at] === 0xff &&
    bytes[at + 1] !== 0xda
  ) {
    const length = view.getUint16(at + 2)
    if (bytes[at + 1] === 0xe1 && text(bytes, at + 4, 4) === "Exif") {
      const tiff = at + 10
      const end = Math.min(at + 2 + length, bytes.length)
      if (tiff + 8 > end) return 1
      const little = text(bytes, tiff, 2) === "II"
      const list = tiff + view.getUint32(tiff + 4, little)
      if (list + 2 > end) return 1
      const count = view.getUint16(list, little)
      for (
        let entry = list + 2, n = 0;
        n < count && entry + 12 <= end;
        n++, entry += 12
      )
        if (view.getUint16(entry, little) === 0x0112)
          return view.getUint16(entry + 8, little)
      return 1
    }
    at += 2 + length
  }
  return 1
}

/** True when the bytes are a JPEG, PNG or WebP that nothing asks to turn. The name of a file proves nothing. */
export function isPlainImage(bytes: Uint8Array) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return jpegDirection(bytes) === 1
  const png = text(bytes, 1, 3) === "PNG"
  const webp = text(bytes, 0, 4) === "RIFF" && text(bytes, 8, 4) === "WEBP"
  if (!png && !webp) return false
  // These can carry a direction too, in a block with this name. It is rare, so such a file is simply drawn again.
  const [a, b, c, d] = [...(png ? "eXIf" : "EXIF")].map((x) => x.charCodeAt(0))
  for (let i = bytes.indexOf(a!); i !== -1; i = bytes.indexOf(a!, i + 1))
    if (bytes[i + 1] === b && bytes[i + 2] === c && bytes[i + 3] === d)
      return false
  return true
}

export const pageName = (original: string, page: number) =>
  `${original.replace(/\.[^.]+$/, "")} p${page}.jpg`

/** Says why a file cannot be used, or null when it can. */
export function refusal(file: File) {
  if (!isPdf(file) && !isImage(file))
    return `${file.name} is not a PDF, JPG, PNG or WebP file.`
  if (file.size > MAX_BYTES) return `${file.name} is larger than 10 MB.`
  if (file.size === 0) return `${file.name} is empty.`
  return null
}

const toJpeg = (canvas: HTMLCanvasElement, name: string) =>
  new Promise<File>((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob
          ? resolve(new File([blob], name, { type: "image/jpeg" }))
          : reject(new PaperError(`${name} could not be drawn.`)),
      "image/jpeg",
      0.88
    )
  )

async function readImage(file: File) {
  if (
    file.size <= FINE_BYTES &&
    isPlainImage(new Uint8Array(await file.arrayBuffer()))
  ) {
    const image = await createImageBitmap(file)
    const fine = Math.max(image.width, image.height) <= FINE_SIDE
    image.close()
    if (fine) return file
  }
  return drawImage(file, pageName(file.name, 1))
}

async function drawImage(file: File, name: string, quarterTurn = false) {
  // "from-image" applies the direction a phone saved with the photo.
  const image = await createImageBitmap(file, {
    imageOrientation: "from-image",
  })
  const shrink = Math.min(1, LONGEST_SIDE / Math.max(image.width, image.height))
  const width = Math.round(image.width * shrink)
  const height = Math.round(image.height * shrink)
  const canvas = document.createElement("canvas")
  canvas.width = quarterTurn ? height : width
  canvas.height = quarterTurn ? width : height
  const pen = canvas.getContext("2d")!
  pen.fillStyle = "#ffffff"
  pen.fillRect(0, 0, canvas.width, canvas.height)
  if (quarterTurn) {
    pen.translate(height, 0)
    pen.rotate(Math.PI / 2)
  }
  pen.drawImage(image, 0, 0, width, height)
  image.close()
  return toJpeg(canvas, name)
}

export const turnPage = (file: File) =>
  drawImage(file, file.name.replace(/\.[^.]+$/, ".jpg"), true)

export async function toPages(file: File, room: number): Promise<File[]> {
  const no = refusal(file)
  if (no) throw new PaperError(no)
  if (!isPdf(file)) {
    try {
      return [await readImage(file)]
    } catch {
      throw new PaperError(`${file.name} could not be opened as an image.`)
    }
  }
  let pdf
  try {
    pdf = await (await import("./pdf")).openPdf(file)
  } catch (error) {
    throw new PaperError(
      (error as Error).name === "PasswordException"
        ? `${file.name} has a password. Remove it and try again.`
        : `${file.name} could not be opened. It may be damaged.`
    )
  }
  try {
    if (pdf.pages > room)
      throw new PaperError(
        `${file.name} has ${pdf.pages} pages. There is room for ${room} more.`
      )
    const pages: File[] = []
    for (let n = 1; n <= pdf.pages; n++)
      pages.push(
        await toJpeg(await pdf.draw(n, PAGE_WIDTH), pageName(file.name, n))
      )
    return pages
  } finally {
    void pdf.close()
  }
}
