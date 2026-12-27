import type { Format } from './types.ts'

export const MIME: Record<Format, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  heic: 'image/heic',
  avif: 'image/avif',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
}

const latin1 = new TextDecoder('latin1')
const utf8 = new TextDecoder()

/** One character per byte. A "latin1" TextDecoder is really windows-1252 and changes some bytes. */
export function ascii(bytes: Uint8Array, start: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(start, start + length))
}

export function view(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}

export function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}

/** Goes by the bytes. File names and declared types are often wrong. */
export function sniff(bytes: Uint8Array): Format | null {
  if (bytes.length < 12) return null
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg'
  if (ascii(bytes, 0, 8) === '\x89PNG\r\n\x1a\n') return 'png'
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') return 'webp'
  if (ascii(bytes, 4, 4) === 'ftyp') {
    const size = Math.min(view(bytes).getUint32(0), bytes.length, 256)
    const brands = ascii(bytes, 8, Math.max(size - 8, 4))
    if (brands.startsWith('avif') || brands.startsWith('avis')) return 'avif'
    if (/^(heic|heix|heim|heis|hevc|mif1|msf1)/.test(brands)) {
      return brands.includes('avif') ? 'avif' : 'heic'
    }
    return brands.startsWith('qt  ') ? 'mov' : 'mp4'
  }
  if (['moov', 'mdat', 'wide', 'free'].includes(ascii(bytes, 4, 4))) return 'mov'
  return null
}

export interface JpegSegment {
  marker: number
  /** From the 0xFF of the marker to the end of the segment. */
  start: number
  end: number
  /** Where the segment's own data starts. */
  data: number
}

/** The segments before the image data, and where the image data starts. */
export function jpegSegments(bytes: Uint8Array): { segments: JpegSegment[]; scan: number } {
  const segments: JpegSegment[] = []
  const data = view(bytes)
  let at = 2
  while (at + 4 <= bytes.length) {
    if (bytes[at] !== 0xff) throw new RangeError('broken JPEG segment')
    const marker = bytes[at + 1]!
    if (marker === 0xff) {
      at += 1
      continue
    }
    if (marker === 0xda) return { segments, scan: at }
    const end = at + 2 + data.getUint16(at + 2)
    if (end > bytes.length || end < at + 4) throw new RangeError('broken JPEG segment')
    segments.push({ marker, start: at, end, data: at + 4 })
    at = end
  }
  throw new RangeError('JPEG without image data')
}

/** The end of the first image, past its EOI. Phones append previews and depth maps after it. */
export function jpegEnd(bytes: Uint8Array, scan: number): number {
  let at = scan
  while (at + 1 < bytes.length) {
    if (bytes[at] !== 0xff) {
      at += 1
      continue
    }
    const marker = bytes[at + 1]!
    if (marker === 0xd9) return at + 2
    if (marker === 0x00 || marker === 0xff || (marker >= 0xd0 && marker <= 0xd7)) {
      at += marker === 0xff ? 1 : 2
      continue
    }
    if (at + 4 > bytes.length) break
    at += 2 + view(bytes).getUint16(at + 2)
  }
  return bytes.length
}

export interface Chunk {
  type: string
  start: number
  end: number
  data: Uint8Array
}

export function pngChunks(bytes: Uint8Array): Chunk[] {
  const chunks: Chunk[] = []
  const data = view(bytes)
  let at = 8
  while (at + 12 <= bytes.length) {
    const length = data.getUint32(at)
    const end = at + 12 + length
    if (end > bytes.length) throw new RangeError('broken PNG chunk')
    const type = ascii(bytes, at + 4, 4)
    chunks.push({ type, start: at, end, data: bytes.subarray(at + 8, at + 8 + length) })
    at = end
    if (type === 'IEND') return chunks
  }
  // Half a file could be missing the very part that says it was made by AI.
  throw new RangeError('PNG without an end')
}

export function webpChunks(bytes: Uint8Array): Chunk[] {
  const chunks: Chunk[] = []
  const data = view(bytes)
  const limit = 8 + data.getUint32(4, true)
  // Some programs count the last byte of padding and do not write it.
  if (limit > bytes.length + 1) throw new RangeError('WebP without an end')
  let at = 12
  while (at + 8 <= limit) {
    const length = data.getUint32(at + 4, true)
    const end = at + 8 + length + (length % 2)
    if (at + 8 + length > bytes.length) throw new RangeError('broken WebP chunk')
    chunks.push({
      type: ascii(bytes, at, 4),
      start: at,
      end: Math.min(end, bytes.length),
      data: bytes.subarray(at + 8, at + 8 + length),
    })
    at = end
  }
  return chunks
}

/** No real prompt is this long. A tiny chunk can expand without end, and a file can have many. */
const MAX_TEXT = 4_000_000
const MAX_ALL_TEXT = 4 * MAX_TEXT

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as Uint8Array<ArrayBuffer>])
    .stream()
    .pipeThrough(new DecompressionStream('deflate'))
  const parts: Uint8Array[] = []
  let total = 0
  for await (const part of stream as unknown as AsyncIterable<Uint8Array>) {
    total += part.length
    if (total > MAX_TEXT) break
    parts.push(part)
  }
  return concat(parts)
}

/** tEXt, zTXt and iTXt, where Stable Diffusion and others keep the prompt. */
export async function pngText(chunks: Chunk[]): Promise<Map<string, string>> {
  const found = new Map<string, string>()
  let total = 0
  const expand = async (data: Uint8Array) => {
    const text = await inflate(data)
    total += text.length
    return text
  }
  for (const { type, data } of chunks) {
    if (total > MAX_ALL_TEXT) throw new RangeError('too much compressed text')
    if (type !== 'tEXt' && type !== 'zTXt' && type !== 'iTXt') continue
    const zero = data.indexOf(0)
    if (zero < 1) continue
    const key = latin1.decode(data.subarray(0, zero))
    try {
      if (type === 'tEXt') found.set(key, latin1.decode(data.subarray(zero + 1)))
      else if (type === 'zTXt') found.set(key, latin1.decode(await expand(data.subarray(zero + 2))))
      else {
        const language = data.indexOf(0, zero + 3)
        const translated = data.indexOf(0, language + 1)
        if (language < 0 || translated < 0) continue
        const text = data.subarray(translated + 1)
        found.set(key, utf8.decode(data[zero + 1] === 1 ? await expand(text) : text))
      }
    } catch {
      found.set(key, '')
    }
  }
  return found
}

export interface Box {
  type: string
  start: number
  end: number
  /** Where the content starts, past the header. */
  data: number
}

/** The MP4/MOV boxes directly inside a range. Stops at the first broken one. */
export function boxes(bytes: Uint8Array, start = 0, end = bytes.length): Box[] {
  const found: Box[] = []
  const data = view(bytes)
  let at = start
  while (at + 8 <= end) {
    let size = data.getUint32(at)
    let header = 8
    if (size === 1 && at + 16 <= end) {
      size = Number(data.getBigUint64(at + 8))
      header = 16
    } else if (size === 0) size = end - at
    if (size < header || at + size > end) break
    found.push({ type: ascii(bytes, at + 4, 4), start: at, end: at + size, data: at + header })
    at += size
  }
  return found
}

export const XMP_UUID = 'be7acfcb97a942e89c71999491e3afac'

export function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export interface VideoField {
  key: string
  value: string
  /** The bytes of the value itself, so it can be blanked without moving anything. */
  start: number
  end: number
}

/** The creation or change date of an mvhd, tkhd or mdhd box, or null when it is empty. */
function headerDate(bytes: Uint8Array, box: Box): string | null {
  const long = bytes[box.data] === 1
  if (box.data + 4 + (long ? 16 : 8) > box.end) return null
  const data = view(bytes)
  const read = (index: number) =>
    long
      ? Number(data.getBigUint64(box.data + 4 + index * 8))
      : data.getUint32(box.data + 4 + index * 4)
  const seconds = read(0) || read(1)
  if (!seconds) return null
  // Counted from 1904. Some programs count from another year, and then the date would be wrong.
  const date = new Date((seconds - 2_082_844_800) * 1000)
  return date.getTime() > 0 ? date.toISOString() : 'data interna do vídeo'
}

/** Text fields, XMP and date of a video, with the positions of what can be blanked. */
export function videoFields(bytes: Uint8Array): {
  fields: VideoField[]
  xmp: VideoField | null
  date: string | null
} {
  const fields: VideoField[] = []
  let xmp: VideoField | null = null
  let date: string | null = null
  const data = view(bytes)
  const field = (key: string, start: number, end: number): VideoField => ({
    key,
    value: utf8.decode(bytes.subarray(start, end)).replace(/\0+$/, '').trim(),
    start,
    end,
  })

  const readMeta = (box: Box) => {
    // In MP4 this box has 4 extra bytes of version and flags. In MOV it does not.
    const plain = ascii(bytes, box.data + 4, 4) === 'hdlr'
    const inside = boxes(bytes, box.data + (plain ? 0 : 4), box.end)
    const keys: string[] = []
    const keysBox = inside.find((item) => item.type === 'keys')
    if (keysBox) {
      let at = keysBox.data + 8
      while (at + 8 <= keysBox.end) {
        const size = data.getUint32(at)
        if (size < 8 || at + size > keysBox.end) break
        keys.push(ascii(bytes, at + 8, size - 8))
        at += size
      }
    }
    const list = inside.find((item) => item.type === 'ilst')
    if (!list) return
    for (const item of boxes(bytes, list.data, list.end)) {
      const index = data.getUint32(item.start + 4)
      const parts = boxes(bytes, item.data, item.end)
      const name = parts.find((part) => part.type === 'name')
      const key =
        keys[index - 1] ??
        (name ? ascii(bytes, name.data + 4, name.end - name.data - 4) : item.type)
      for (const part of parts) {
        if (part.type === 'data' && part.end - part.data > 8) {
          fields.push(field(key, part.data + 8, part.end))
        }
      }
    }
  }

  const readUserData = (box: Box) => {
    for (const item of boxes(bytes, box.data, box.end)) {
      if (item.type === 'meta') readMeta(item)
      else if (item.type === 'XMP_') xmp ??= field('XMP', item.data, item.end)
      else if (item.type.startsWith('\xa9') && item.end - item.data > 4) {
        fields.push(field(item.type, item.data + 4, item.end))
      } else if (item.type === 'loci') fields.push(field('loci', item.data + 4, item.end))
    }
  }

  const top = boxes(bytes)
  const rest = bytes.subarray(top.at(-1)?.end ?? 0)
  // A box needs 8 bytes, so a few empty ones at the end are only padding.
  const isCut = rest.length >= 8 || rest.some((byte) => byte !== 0)
  if (!top.some(({ type }) => type === 'moov') || isCut) {
    throw new RangeError('incomplete video')
  }
  const walk = (start: number, end: number) => {
    for (const box of boxes(bytes, start, end)) {
      if (['moov', 'trak', 'mdia'].includes(box.type)) walk(box.data, box.end)
      else if (['mvhd', 'tkhd', 'mdhd'].includes(box.type)) date ??= headerDate(bytes, box)
      else if (box.type === 'udta') readUserData(box)
      else if (box.type === 'meta') readMeta(box)
      else if (box.type === 'uuid' && hex(bytes.subarray(box.data, box.data + 16)) === XMP_UUID) {
        xmp ??= field('XMP', box.data + 16, box.end)
      }
    }
  }
  walk(0, bytes.length)
  return { fields, xmp, date }
}
