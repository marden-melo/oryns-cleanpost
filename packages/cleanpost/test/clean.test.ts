import assert from 'node:assert/strict'
import { test } from 'node:test'
import { jpegSegments, pngChunks, webpChunks } from '../src/container.ts'
import { clean, inspect } from '../src/node.ts'
import {
  contains,
  DST,
  exif,
  exifSegment,
  fixture,
  jpegWith,
  orientation,
  pngWith,
  userComment,
  webpWith,
  xmp,
  xmpSegment,
} from './build.ts'

const AI = `Iptc4xmpExt:DigitalSourceType="${DST}trainedAlgorithmicMedia"`

test('JPEG: private data leaves, the AI declaration, rotation and pixels stay', async () => {
  const plain = await fixture('plain.jpg')
  const bytes = jpegWith(plain, [
    exifSegment(),
    xmpSegment(
      xmp(
        `${AI} xmp:CreatorTool="Gerador X" Iptc4xmpExt:AIPromptInformation="segredo do cliente"`,
        '<dc:creator><rdf:Seq><rdf:li>Maria Teste</rdf:li></rdf:Seq></dc:creator><dc:rights><rdf:Alt><rdf:li xml:lang="x-default">© Estúdio</rdf:li></rdf:Alt></dc:rights>',
      ),
    ),
    [0xfe, Buffer.from('comentário interno')],
  ])
  const result = await clean(bytes)
  assert.equal(result.after.level, 'created')
  assert.deepEqual(result.after.privateData, [])
  for (const secret of ['Canon', 'SERIE-0123456', 'Maria Teste', 'segredo', 'comentário interno']) {
    assert.ok(contains(bytes, secret), `the sample should have ${secret}`)
    assert.ok(!contains(result.bytes, secret), secret)
  }
  assert.ok(contains(result.bytes, '© Estúdio'), 'copyright is not private data')
  assert.equal(orientation(result.bytes), 6)
  const pixels = (file: Uint8Array) => Buffer.from(file.subarray(jpegSegments(file).scan))
  assert.ok(pixels(result.bytes).equals(pixels(plain)))
})

test('JPEG: extra images after the end leave too', async () => {
  const plain = await fixture('plain.jpg')
  const bytes = new Uint8Array(Buffer.concat([plain, jpegWith(plain, [exifSegment()])]))
  const result = await clean(bytes)
  assert.ok(!contains(result.bytes, 'SERIE-0123456'))
  assert.equal(result.notes.length, 1)
})

test('PNG: the prompt leaves and the AI declaration takes its place', async () => {
  const plain = await fixture('plain.png')
  const bytes = pngWith(plain, [
    ['tEXt', Buffer.from('parameters\0campanha secreta\nSteps: 30')],
    ['eXIf', exif()],
  ])
  const result = await clean(bytes)
  assert.ok(!contains(result.bytes, 'campanha secreta'))
  assert.equal(result.after.level, 'created')
  assert.equal(result.after.signals[0]?.channel, 'iptc')
  assert.equal(orientation(result.bytes), 6)
  const image = (file: Uint8Array) =>
    pngChunks(file)
      .filter(({ type }) => type === 'IDAT')
      .map(({ data }) => Buffer.from(data))
  assert.deepEqual(image(result.bytes), image(plain))
})

test('JPEG: a prompt in the EXIF comment becomes the AI declaration', async () => {
  const comment = 'campanha secreta\nSteps: 30, Sampler: Euler a, Seed: 1'
  const bytes = jpegWith(await fixture('plain.jpg'), [userComment(comment)])
  const result = await clean(bytes)
  assert.equal(result.before.signals[0]?.tool, 'Stable Diffusion')
  assert.equal(result.after.level, 'created')
  assert.deepEqual(result.after.privateData, [])
})

test('WebP: same promise', async () => {
  const plain = await fixture('plain.webp')
  const result = await clean(webpWith(plain, 240, 160, xmp(AI)))
  assert.deepEqual(result.after.privateData, [])
  assert.equal(result.after.level, 'created')
  assert.equal(orientation(result.bytes), 6)
  const [header] = webpChunks(result.bytes)
  assert.equal(header?.type, 'VP8X')
  assert.equal(Buffer.from(header!.data).readUIntLE(4, 3), 239)
})

test('MP4: the location leaves and nothing moves', async () => {
  const plain = await fixture('plain.mp4')
  const result = await clean(plain)
  assert.deepEqual(
    result.removed.map(({ kind }) => kind),
    ['location'],
  )
  assert.deepEqual(result.after.privateData, [])
  assert.equal(result.bytes.length, plain.length)
})

test('the Chinese AI mark stays', async () => {
  const bytes = jpegWith(await fixture('plain.jpg'), [
    exifSegment(),
    xmpSegment(
      xmp(
        `TC260:AIGC="{&quot;Label&quot;:&quot;1&quot;,&quot;ContentProducer&quot;:&quot;X&quot;}"`,
      ),
    ),
  ])
  const result = await clean(bytes)
  assert.ok(result.after.signals.some(({ value }) => value === 'AIGC 1'))
})

test('refuses signed files and leaves clean files alone', async () => {
  for (const name of ['created.jpg', 'edited.jpg', 'collage.png', 'created.webp']) {
    await assert.rejects(clean(await fixture(name)), { code: 'signed' }, name)
  }
  const plain = await fixture('plain.png')
  assert.ok(Buffer.from((await clean(plain)).bytes).equals(plain))
})

test('cleaning twice changes nothing the second time', async () => {
  const once = await clean(
    jpegWith(await fixture('plain.jpg'), [exifSegment(), xmpSegment(xmp(AI))]),
  )
  const twice = await clean(once.bytes)
  assert.ok(Buffer.from(twice.bytes).equals(once.bytes))
  assert.equal((await inspect(twice.bytes)).level, 'created')
})
