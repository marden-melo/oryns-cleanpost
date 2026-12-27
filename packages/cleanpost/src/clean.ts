import {
  concat,
  hex,
  boxes,
  jpegEnd,
  jpegSegments,
  pngChunks,
  sniff,
  videoFields,
  view,
  webpChunks,
  ascii,
} from './container.ts'
import { inspect } from './inspect.ts'
import { xmpValue } from './metadata.ts'
import { CheckError, type Inspection, type PrivateData } from './types.ts'

export interface CleanResult {
  bytes: Uint8Array
  removed: PrivateData[]
  before: Inspection
  after: Inspection
  notes: string[]
}

const encoder = new TextEncoder()
const escapeXml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const DST = 'http://cv.iptc.org/newscodes/digitalsourcetype/'

/**
 * A new, small XMP with only what must survive: what the file says about AI and the copyright notice.
 * A hint stays a hint. The name of a program, or a prompt, does not prove that AI made the file, so
 * it never becomes a declaration.
 */
function keepXmp(before: Inspection, xmp: string | null, label: string | null): string | null {
  const official = before.signals.find(({ channel }) => channel === 'iptc')
  const declared =
    (xmp && xmpValue(xmp, 'DigitalSourceType')) ?? (official ? `${DST}${official.value}` : null)
  const system = xmp && xmpValue(xmp, 'AISystemUsed')
  const china = (xmp && xmpValue(xmp, 'AIGC')) ?? label
  const tool =
    before.level === 'none' && !system
      ? before.signals.find(({ value }) => !value.startsWith('AIGC '))?.tool
      : null
  const rights = xmp && xmpValue(xmp, 'rights')
  const fields = [
    declared && `Iptc4xmpExt:DigitalSourceType="${escapeXml(declared)}"`,
    system && `Iptc4xmpExt:AISystemUsed="${escapeXml(system)}"`,
    tool && `xmp:CreatorTool="${escapeXml(tool)}"`,
    china && `TC260:AIGC="${escapeXml(china)}"`,
  ].filter(Boolean)
  if (!fields.length && !rights) return null
  const copyright = rights
    ? `<dc:rights><rdf:Alt><rdf:li xml:lang="x-default">${escapeXml(rights)}</rdf:li></rdf:Alt></dc:rights>`
    : ''
  return (
    '<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?>' +
    '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
    '<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" ' +
    (tool ? 'xmlns:xmp="http://ns.adobe.com/xap/1.0/" ' : '') +
    'xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" ' +
    `xmlns:TC260="http://www.tc260.org.cn/ns/AIGC/1.0/" ${fields.join(' ')}>${copyright}</rdf:Description>` +
    '</rdf:RDF></x:xmpmeta><?xpacket end="r"?>'
  )
}

/** The orientation tag, straight from the TIFF block, or 1. */
function orientationOf(tiff: Uint8Array): number {
  if (tiff.length < 14) return 1
  const little = tiff[0] === 0x49
  const data = view(tiff)
  const start = data.getUint32(4, little)
  if (start + 2 > tiff.length) return 1
  const count = data.getUint16(start, little)
  for (let index = 0; index < count; index++) {
    const at = start + 2 + index * 12
    if (at + 12 > tiff.length) break
    if (data.getUint16(at, little) === 0x0112) {
      const value = data.getUint16(at + 8, little)
      return value >= 1 && value <= 8 ? value : 1
    }
  }
  return 1
}

/** An EXIF block with the orientation and nothing else. */
function orientationExif(orientation: number): Uint8Array {
  return new Uint8Array([
    0x4d,
    0x4d,
    0,
    0x2a,
    0,
    0,
    0,
    8,
    0,
    1,
    0x01,
    0x12,
    0,
    3,
    0,
    0,
    0,
    1,
    0,
    orientation,
    0,
    0,
    0,
    0,
    0,
    0,
  ])
}

function jpegSegment(marker: number, body: Uint8Array): Uint8Array {
  const length = body.length + 2
  return concat([new Uint8Array([0xff, marker, length >> 8, length & 0xff]), body])
}

function cleanJpeg(bytes: Uint8Array, xmp: string | null, notes: string[]): Uint8Array {
  const { segments, scan } = jpegSegments(bytes)
  const head: Uint8Array[] = []
  const rest: Uint8Array[] = []
  let orientation = 1
  for (const { marker, start, end, data } of segments) {
    const id = ascii(bytes, data, Math.min(32, end - data))
    if (marker === 0xe1 && id.startsWith('Exif\0\0')) {
      orientation = orientationOf(bytes.subarray(data + 6, end))
      continue
    }
    if (marker === 0xe0 && id.startsWith('JFIF')) head.push(bytes.subarray(start, end))
    // Colour depends on the ICC profile and on Adobe's APP14. The other blocks are only data about the photo.
    else if (marker === 0xe2 && id.startsWith('ICC_PROFILE')) rest.push(bytes.subarray(start, end))
    else if (marker === 0xee && id.startsWith('Adobe')) rest.push(bytes.subarray(start, end))
    else if ((marker >= 0xe0 && marker <= 0xef) || marker === 0xfe) continue
    else rest.push(bytes.subarray(start, end))
  }
  if (orientation !== 1) {
    head.push(jpegSegment(0xe1, concat([encoder.encode('Exif\0\0'), orientationExif(orientation)])))
  }
  if (xmp) head.push(jpegSegment(0xe1, encoder.encode(`http://ns.adobe.com/xap/1.0/\0${xmp}`)))
  const end = jpegEnd(bytes, scan)
  if (end < bytes.length) {
    notes.push('Saíram também imagens extras do fim do arquivo, como prévia ou mapa de HDR.')
  }
  return concat([bytes.subarray(0, 2), ...head, ...rest, bytes.subarray(scan, end)])
}

const CRC = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
  return value >>> 0
})

function pngChunk(type: string, body: Uint8Array): Uint8Array {
  const chunk = concat([new Uint8Array(4), encoder.encode(type), body, new Uint8Array(4)])
  let crc = 0xffffffff
  for (const byte of chunk.subarray(4, chunk.length - 4)) {
    crc = CRC[(crc ^ byte) & 0xff]! ^ (crc >>> 8)
  }
  view(chunk).setUint32(0, body.length)
  view(chunk).setUint32(chunk.length - 4, (crc ^ 0xffffffff) >>> 0)
  return chunk
}

function cleanPng(bytes: Uint8Array, xmp: string | null): Uint8Array {
  const parts = [bytes.subarray(0, 8)]
  for (const { type, start, end, data } of pngChunks(bytes)) {
    if (['tEXt', 'zTXt', 'iTXt', 'tIME'].includes(type)) continue
    if (type === 'eXIf') {
      const orientation = orientationOf(data)
      if (orientation !== 1) parts.push(pngChunk('eXIf', orientationExif(orientation)))
      continue
    }
    parts.push(bytes.subarray(start, end))
    if (type === 'IHDR' && xmp) {
      parts.push(pngChunk('iTXt', encoder.encode(`XML:com.adobe.xmp\0\0\0\0\0${xmp}`)))
    }
  }
  return concat(parts)
}

function webpChunk(type: string, body: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(8 + body.length + (body.length % 2))
  chunk.set(encoder.encode(type))
  view(chunk).setUint32(4, body.length, true)
  chunk.set(body, 8)
  return chunk
}

/** The canvas size, needed when a simple WebP has to gain an extended header. */
function webpSize(
  type: string,
  data: Uint8Array,
): { width: number; height: number; alpha: boolean } {
  if (type === 'VP8L') {
    const bits = view(data).getUint32(1, true)
    return {
      width: (bits & 0x3fff) + 1,
      height: ((bits >>> 14) & 0x3fff) + 1,
      alpha: ((bits >>> 28) & 1) === 1,
    }
  }
  return {
    width: view(data).getUint16(6, true) & 0x3fff,
    height: view(data).getUint16(8, true) & 0x3fff,
    alpha: false,
  }
}

function cleanWebp(bytes: Uint8Array, xmp: string | null): Uint8Array {
  const chunks = webpChunks(bytes)
  const exif = chunks.find(({ type }) => type === 'EXIF')?.data
  const tiff = exif && ascii(exif, 0, 4) === 'Exif' ? exif.subarray(6) : exif
  const orientation = tiff ? orientationOf(tiff) : 1
  const kept = chunks.filter(({ type }) => !['EXIF', 'XMP ', 'VP8X'].includes(type))
  const extra: Uint8Array[] = []
  if (orientation !== 1) extra.push(webpChunk('EXIF', orientationExif(orientation)))
  if (xmp) extra.push(webpChunk('XMP ', encoder.encode(xmp)))

  const known = chunks.find(({ type }) => type === 'VP8X')?.data
  const parts = kept.map(({ start, end }) => bytes.subarray(start, end))
  if (known || extra.length) {
    const header = new Uint8Array(10)
    if (known) header.set(known.subarray(0, 10))
    else {
      const image = kept.find(({ type }) => type === 'VP8 ' || type === 'VP8L')
      if (!image) throw new RangeError('WebP without image data')
      const { width, height, alpha } = webpSize(image.type, image.data)
      if (alpha) header[0] = 0x10
      const data = view(header)
      data.setUint16(4, (width - 1) & 0xffff, true)
      header[6] = (width - 1) >> 16
      data.setUint16(7, (height - 1) & 0xffff, true)
      header[9] = (height - 1) >> 16
    }
    header[0] = (header[0]! & ~0x0c) | (orientation !== 1 ? 0x08 : 0) | (xmp ? 0x04 : 0)
    parts.unshift(webpChunk('VP8X', header))
  }
  const body = concat([...parts, ...extra])
  const head = concat([bytes.subarray(0, 4), new Uint8Array(4), encoder.encode('WEBP')])
  view(head).setUint32(4, body.length + 4, true)
  return concat([head, body])
}

const VIDEO_PRIVATE =
  /^\xa9(xyz|mak|mod|day|ART|aut|swr|nam|cmt|des)$|^loci$|^desc$|location|quicktime\.(make|model|creationdate|author|artist|software|comment|description|displayname|title|camera)|android\.(manufacturer|model|version)|prompt|workflow|parameters/i

/** Blanks values where they are. Nothing moves, so the video itself is untouched. */
function cleanVideo(bytes: Uint8Array, xmp: string | null, notes: string[]): Uint8Array {
  const out = bytes.slice()
  const { fields, xmp: block } = videoFields(out)
  for (const { key, start, end } of fields) {
    if (VIDEO_PRIVATE.test(key)) out.fill(key === 'loci' ? 0 : 0x20, start, end)
  }
  if (block) {
    const text = encoder.encode(xmp ?? '')
    out.fill(0x20, block.start, block.end)
    if (text.length <= block.end - block.start) out.set(text, block.start)
    else throw new RangeError('no room for the AI declaration')
  } else if (xmp) {
    // A free-standing box at the end is allowed and does not shift anything.
    const text = encoder.encode(xmp)
    const box = new Uint8Array(24 + text.length)
    view(box).setUint32(0, box.length)
    box.set(encoder.encode('uuid'), 4)
    box.set(
      [
        0xbe, 0x7a, 0xcf, 0xcb, 0x97, 0xa9, 0x42, 0xe8, 0x9c, 0x71, 0x99, 0x94, 0x91, 0xe3, 0xaf,
        0xac,
      ],
      8,
    )
    box.set(text, 24)
    // After padding, the new box could not be read.
    const end = boxes(out).at(-1)?.end
    return cleanDates(concat([out.subarray(0, end), box]), notes)
  }
  return cleanDates(out, notes)
}

function cleanDates(bytes: Uint8Array, notes: string[]): Uint8Array {
  const walk = (start: number, end: number) => {
    for (const box of boxes(bytes, start, end)) {
      if (['moov', 'trak', 'mdia'].includes(box.type)) walk(box.data, box.end)
      else if (['mvhd', 'tkhd', 'mdhd'].includes(box.type)) {
        bytes.fill(0, box.data + 4, box.data + 4 + (bytes[box.data] === 1 ? 16 : 8))
      } else if (
        box.type === 'uuid' &&
        hex(bytes.subarray(box.data, box.data + 4)) === '50524f46'
      ) {
        notes.push('Há um bloco extra do fabricante que não sabemos limpar.')
      }
    }
  }
  walk(0, bytes.length)
  return bytes
}

/**
 * Removes private data and keeps every declaration of AI.
 * Refuses signed files: any change would break the credential.
 */
export async function clean(bytes: Uint8Array): Promise<CleanResult> {
  const format = sniff(bytes)
  if (format === 'heic' || format === 'avif') {
    throw new CheckError(
      'unsupported',
      'Ainda não limpamos HEIC e AVIF. No iPhone ou no Mac, compartilhe a foto sem a localização, ou exporte em JPEG.',
    )
  }
  const { inspection: before, xmp, china } = await inspect(bytes, { withXmp: true })
  if (before.credential.state !== 'none') {
    throw new CheckError(
      'signed',
      'Este arquivo tem uma credencial C2PA. Limpar quebraria a assinatura, então não mexemos nele. Exporte de novo no programa de origem, com a localização desligada.',
    )
  }
  const notes: string[] = []
  const kept = keepXmp(before, xmp, format === 'png' ? china : null)
  let cleaned: Uint8Array
  try {
    cleaned =
      before.format === 'jpeg'
        ? cleanJpeg(bytes, kept, notes)
        : before.format === 'png'
          ? cleanPng(bytes, kept)
          : before.format === 'webp'
            ? cleanWebp(bytes, kept)
            : cleanVideo(bytes, kept, notes)
  } catch {
    throw new CheckError(
      'unreadable',
      'O arquivo está fora do padrão e não dá para limpar com segurança.',
    )
  }
  const { inspection: after } = await inspect(cleaned, { withXmp: true })
  // The promise of this function. If it ever fails, no file comes out.
  if (after.level !== before.level || (before.signals.length && !after.signals.length)) {
    throw new CheckError(
      'unreadable',
      'A limpeza mudaria a informação sobre IA, então foi cancelada.',
    )
  }
  if (before.level === 'none' && before.signals.length) {
    notes.push(
      'O arquivo só tem pistas de IA. Elas continuam nele, sem o prompt, e nada foi declarado por você: confira e decida.',
    )
  }
  const left = new Set(after.privateData.map((item) => item.label))
  return {
    bytes: cleaned,
    removed: before.privateData.filter((item) => !left.has(item.label)),
    before,
    after,
    notes,
  }
}
