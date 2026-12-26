import { readFile } from 'node:fs/promises'
import ExifReader from 'exifreader'

export const fixture = async (name: string) =>
  new Uint8Array(await readFile(new URL(`fixtures/${name}`, import.meta.url)))

export const DST = 'http://cv.iptc.org/newscodes/digitalsourcetype/'

export const xmp = (attributes: string, inside = '') =>
  `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:TC260="http://www.tc260.org.cn/ns/AIGC/1.0/" ${attributes}>${inside}</rdf:Description></rdf:RDF></x:xmpmeta>`

const text = (value: string) => Buffer.from(value, 'utf8')

export function jpegWith(bytes: Uint8Array, bodies: [number, Buffer][]): Uint8Array {
  const parts = bodies.flatMap(([marker, body]) => {
    const head = Buffer.from([0xff, marker, 0, 0])
    head.writeUInt16BE(body.length + 2, 2)
    return [head, body]
  })
  return new Uint8Array(Buffer.concat([bytes.subarray(0, 2), ...parts, bytes.subarray(2)]))
}

export const xmpSegment = (value: string): [number, Buffer] => [
  0xe1,
  text(`http://ns.adobe.com/xap/1.0/\0${value}`),
]

/** An EXIF block with camera, serial number, author, date, GPS and orientation 6. */
export function exif(): Buffer {
  const ascii = (value: string) => text(`${value}\0`)
  const rational = (...pairs: number[]) => {
    const out = Buffer.alloc(pairs.length * 4)
    pairs.forEach((value, index) => out.writeUInt32BE(value, index * 4))
    return out
  }
  type Entry = [tag: number, type: number, count: number, value: Buffer]
  const block = (entries: Entry[], at: number) => {
    const head = Buffer.alloc(2 + entries.length * 12 + 4)
    head.writeUInt16BE(entries.length)
    const extra: Buffer[] = []
    let free = at + head.length
    entries.forEach(([tag, type, count, value], index) => {
      const start = 2 + index * 12
      head.writeUInt16BE(tag, start)
      head.writeUInt16BE(type, start + 2)
      head.writeUInt32BE(count, start + 4)
      if (value.length <= 4) value.copy(head, start + 8)
      else {
        head.writeUInt32BE(free, start + 8)
        extra.push(value)
        free += value.length
      }
    })
    return Buffer.concat([head, ...extra])
  }
  const string = (tag: number, value: string): Entry => {
    const data = ascii(value)
    return [tag, 2, data.length, data]
  }
  const long = (value: number) => rational(value)
  const main = (exifAt: number, gpsAt: number) =>
    block(
      [
        string(0x010f, 'Canon'),
        string(0x0110, 'EOS R6'),
        [0x0112, 3, 1, Buffer.from([0, 6, 0, 0])],
        string(0x0132, '2026:10:12 18:42:07'),
        string(0x013b, 'Maria Teste'),
        [0x8769, 4, 1, long(exifAt)],
        [0x8825, 4, 1, long(gpsAt)],
      ],
      8,
    )
  const exifAt = 8 + main(0, 0).length
  const details = block([string(0xa431, 'SERIE-0123456')], exifAt)
  const gpsAt = exifAt + details.length
  const gps = block(
    [
      string(0x0001, 'S'),
      [0x0002, 5, 3, rational(23, 1, 33, 1, 2, 1)],
      string(0x0003, 'W'),
      [0x0004, 5, 3, rational(46, 1, 38, 1, 0, 1)],
    ],
    gpsAt,
  )
  return Buffer.concat([
    Buffer.from([0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8]),
    main(exifAt, gpsAt),
    details,
    gps,
  ])
}

export const exifSegment = (): [number, Buffer] => [0xe1, Buffer.concat([text('Exif\0\0'), exif()])]

const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
  return value >>> 0
})

export function pngWith(bytes: Uint8Array, chunks: [string, Buffer][]): Uint8Array {
  const parts = chunks.map(([type, body]) => {
    const out = Buffer.concat([Buffer.alloc(4), text(type), body, Buffer.alloc(4)])
    out.writeUInt32BE(body.length)
    let crc = 0xffffffff
    for (const byte of out.subarray(4, -4)) crc = crcTable[(crc ^ byte) & 0xff]! ^ (crc >>> 8)
    out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, out.length - 4)
    return out
  })
  // After the signature and IHDR.
  return new Uint8Array(Buffer.concat([bytes.subarray(0, 33), ...parts, bytes.subarray(33)]))
}

/** WebP in its simple form, with EXIF and XMP added in the extended form. */
export function webpWith(bytes: Uint8Array, width: number, height: number, xmpText: string) {
  const chunk = (type: string, body: Buffer) => {
    const head = Buffer.concat([text(type), Buffer.alloc(4)])
    head.writeUInt32LE(body.length, 4)
    return Buffer.concat([head, body, Buffer.alloc(body.length % 2)])
  }
  const header = Buffer.alloc(10)
  header[0] = 0x0c
  header.writeUIntLE(width - 1, 4, 3)
  header.writeUIntLE(height - 1, 7, 3)
  const body = Buffer.concat([
    text('WEBP'),
    chunk('VP8X', header),
    bytes.subarray(12),
    chunk('EXIF', exif()),
    chunk('XMP ', text(xmpText)),
  ])
  const head = Buffer.concat([text('RIFF'), Buffer.alloc(4)])
  head.writeUInt32LE(body.length, 4)
  return new Uint8Array(Buffer.concat([head, body]))
}

export const orientation = (bytes: Uint8Array) =>
  (ExifReader.load(bytes.slice().buffer) as { Orientation?: { value: number } }).Orientation?.value

export const contains = (bytes: Uint8Array, value: string) =>
  Buffer.from(bytes).includes(Buffer.from(value))

/** EXIF with one text, in ImageDescription. */
export function textExif(value: string): [number, Buffer] {
  const data = text(`${value}\0`)
  const tiff = Buffer.alloc(26)
  tiff.set([0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x0e, 0, 2])
  tiff.writeUInt32BE(data.length, 14)
  tiff.writeUInt32BE(26, 18)
  return [0xe1, Buffer.concat([text('Exif\0\0'), tiff, data])]
}

/** EXIF UserComment in UNICODE, the way Stable Diffusion WebUI writes it. */
export function userComment(value: string): [number, Buffer] {
  const data = Buffer.concat([text('UNICODE\0'), Buffer.from(value, 'utf16le').swap16()])
  const tiff = Buffer.alloc(44)
  tiff.set([0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x87, 0x69, 0, 4, 0, 0, 0, 1, 0, 0, 0, 26])
  tiff.set([0, 1, 0x92, 0x86, 0, 7], 26)
  tiff.writeUInt32BE(data.length, 32)
  tiff.writeUInt32BE(44, 36)
  return [0xe1, Buffer.concat([text('Exif\0\0'), tiff, data])]
}
