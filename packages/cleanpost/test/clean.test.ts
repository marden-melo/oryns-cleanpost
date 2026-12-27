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

test('PNG: the prompt leaves and the name of the generator stays as a hint', async () => {
  const plain = await fixture('plain.png')
  const bytes = pngWith(plain, [
    ['tEXt', Buffer.from('parameters\0campanha secreta\nSteps: 30')],
    ['eXIf', exif()],
  ])
  const result = await clean(bytes)
  assert.ok(!contains(result.bytes, 'campanha secreta'))
  assert.equal(result.after.level, 'none')
  assert.deepEqual(
    result.after.signals.map(({ level, tool }) => [level, tool]),
    [['hint', 'Stable Diffusion']],
  )
  assert.match(result.notes.join(), /nada foi declarado/)
  assert.equal(orientation(result.bytes), 6)
  const image = (file: Uint8Array) =>
    pngChunks(file)
      .filter(({ type }) => type === 'IDAT')
      .map(({ data }) => Buffer.from(data))
  assert.deepEqual(image(result.bytes), image(plain))
})

test('JPEG: a prompt in the EXIF comment leaves its hint and no declaration', async () => {
  const comment = 'campanha secreta\nSteps: 30, Sampler: Euler a, Seed: 1'
  const bytes = jpegWith(await fixture('plain.jpg'), [userComment(comment)])
  const result = await clean(bytes)
  assert.ok(!contains(result.bytes, 'campanha secreta'))
  for (const { level, signals } of [result.before, result.after]) {
    assert.equal(level, 'none')
    assert.equal(signals[0]?.tool, 'Stable Diffusion')
  }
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

test('one hint is never turned into a declaration, and never lost', async () => {
  const [jpg, png] = [await fixture('plain.jpg'), await fixture('plain.png')]
  const label = '{"Label":"2","ContentProducer":"X"}'
  const files = {
    'the name of a program': jpegWith(jpg, [xmpSegment(xmp('xmp:CreatorTool="Gemini"'))]),
    'the name of a program in PNG': pngWith(png, [['tEXt', Buffer.from('Software\0Canva AI')]]),
    'the system that was used': jpegWith(jpg, [
      xmpSegment(xmp('Iptc4xmpExt:AISystemUsed="Gerador X"')),
    ]),
    'a possible AI label in PNG': pngWith(png, [['tEXt', Buffer.from(`AIGC\0${label}`)]]),
    'a camera photo opened in a generator': jpegWith(jpg, [
      xmpSegment(
        xmp(`Iptc4xmpExt:DigitalSourceType="${DST}digitalCapture" xmp:CreatorTool="Gemini"`),
      ),
    ]),
  }
  for (const [name, bytes] of Object.entries(files)) {
    const { before, after, bytes: cleaned } = await clean(bytes)
    assert.equal(before.level, 'none', name)
    assert.equal(after.level, 'none', name)
    assert.deepEqual(
      after.signals.map(({ value }) => value),
      before.signals.map(({ value }) => value),
      name,
    )
    assert.equal(before.signals.length, 1, name)
    assert.ok(!contains(cleaned, 'trainedAlgorithmicMedia'), name)
    assert.ok(Buffer.from((await clean(cleaned)).bytes).equals(cleaned), name)
  }
})

test('a declaration in a PNG text field stays', async () => {
  const text = Buffer.from(`DigitalSourceType\0${DST}trainedAlgorithmicMedia`)
  const { after } = await clean(pngWith(await fixture('plain.png'), [['tEXt', text]]))
  assert.equal(after.level, 'created')
})

/** The sample video with one more text field, and padding after the last box. */
async function videoWith(key: string, value: string, padding = 0): Promise<Uint8Array> {
  const box = (type: string, body: Buffer) => {
    const size = Buffer.alloc(4)
    size.writeUInt32BE(body.length + 8)
    return Buffer.concat([size, Buffer.from(type, 'latin1'), body])
  }
  const plain = Buffer.from(await fixture('plain.mp4'))
  const data = box(
    'data',
    Buffer.concat([Buffer.from([0, 0, 0, 1, 0, 0, 0, 0]), Buffer.from(value)]),
  )
  const meta = Buffer.concat([
    Buffer.alloc(4),
    box('hdlr', Buffer.from('\0\0\0\0\0\0\0\0mdirappl\0\0\0\0\0\0\0\0\0', 'latin1')),
    box('ilst', box(key, data)),
  ])
  const extra = box('udta', box('meta', meta))
  const moov = plain.indexOf('moov') - 4
  const end = moov + plain.readUInt32BE(moov)
  const bytes = Buffer.concat([
    plain.subarray(0, end),
    extra,
    plain.subarray(end),
    Buffer.alloc(padding),
  ])
  bytes.writeUInt32BE(end - moov + extra.length, moov)
  return new Uint8Array(bytes)
}

test('MP4: a prompt in the description leaves, with or without padding at the end', async () => {
  for (const padding of [0, 5]) {
    const bytes = await videoWith('desc', 'prompt: {"3": "campanha secreta"}', padding)
    const { before, after, bytes: cleaned } = await clean(bytes)
    assert.equal(before.signals[0]?.tool, 'ComfyUI')
    assert.ok(!contains(cleaned, 'campanha secreta'))
    assert.deepEqual([after.level, after.signals[0]?.tool], ['none', 'ComfyUI'])
  }
})
