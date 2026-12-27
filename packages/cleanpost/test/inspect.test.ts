import assert from 'node:assert/strict'
import { test } from 'node:test'
import { deflateSync } from 'node:zlib'
import { readManifests } from '../src/credential.ts'
import { sourceType, xmpValue } from '../src/metadata.ts'
import { inspect } from '../src/node.ts'
import { DST, exifSegment, fixture, textExif, jpegWith, pngWith, xmp, xmpSegment } from './build.ts'

test('a plain file has no signal, and says what it could not check', async () => {
  for (const name of ['plain.jpg', 'plain.png', 'plain.webp', 'plain.mp4']) {
    const result = await inspect(await fixture(name))
    assert.equal(result.level, 'none', name)
    assert.deepEqual(result.signals, [], name)
    assert.equal(result.credential.state, 'none', name)
    assert.ok(result.notChecked.some((text) => text.includes('SynthID')))
  }
})

test('reads C2PA: created, edited and a collage with one AI part', async () => {
  const expected = {
    'created.jpg': ['created', 'Example Generator'],
    'created.webp': ['created', 'Example Generator'],
    'edited.jpg': ['edited', 'Adobe Firefly'],
    'collage.png': ['composite', 'Example Generator'],
  }
  for (const [name, [level, tool]] of Object.entries(expected)) {
    const result = await inspect(await fixture(name))
    assert.equal(result.level, level, name)
    assert.equal(result.signals[0]?.tool, tool, name)
    assert.equal(result.credential.state, 'valid', name)
  }
})

test('an AI image stays "created" after a later edit', async () => {
  const result = await inspect(await fixture('edited-from-ai.jpg'))
  assert.equal(result.level, 'created')
})

test('a changed byte breaks the credential', async () => {
  const bytes = await fixture('created.jpg')
  bytes[bytes.length - 40]! ^= 0xff
  const { credential, level } = await inspect(bytes)
  assert.equal(credential.state, 'invalid')
  assert.deepEqual(credential.problems, ['O arquivo mudou depois de assinado.'])
  assert.equal(level, 'created', 'the claim is still reported')
})

test('reads the IPTC field as an attribute and as an element', async () => {
  const plain = await fixture('plain.jpg')
  const forms = [
    xmp(
      `Iptc4xmpExt:DigitalSourceType="${DST}trainedAlgorithmicMedia" xmp:CreatorTool="Gerador X"`,
    ),
    xmp(
      '',
      `<Iptc4xmpExt:DigitalSourceType>${DST}trainedAlgorithmicMedia</Iptc4xmpExt:DigitalSourceType>`,
    ),
    xmp('', `<Iptc4xmpExt:DigitalSourceType rdf:resource="${DST}trainedAlgorithmicMedia/"/>`),
  ]
  for (const form of forms) {
    const result = await inspect(jpegWith(plain, [xmpSegment(form)]))
    assert.equal(result.level, 'created')
    assert.equal(result.signals[0]?.channel, 'iptc')
  }
})

test('a camera value in the IPTC field is not an AI signal', async () => {
  const bytes = jpegWith(await fixture('plain.jpg'), [
    xmpSegment(xmp(`Iptc4xmpExt:DigitalSourceType="${DST}digitalCapture"`)),
  ])
  assert.equal((await inspect(bytes)).level, 'none')
})

test('a prompt in a PNG is a hint, not an official declaration', async () => {
  const bytes = pngWith(await fixture('plain.png'), [
    ['tEXt', Buffer.from('parameters\0gato astronauta\nSteps: 30, Seed: 1')],
  ])
  const result = await inspect(bytes)
  assert.equal(result.level, 'none')
  assert.equal(result.signals[0]?.level, 'hint')
  assert.equal(result.signals[0]?.tool, 'Stable Diffusion')
  assert.equal(result.privateData[0]?.kind, 'prompt')
})

test('ordinary words do not look like a generator', async () => {
  const bytes = jpegWith(await fixture('plain.jpg'), [
    xmpSegment(xmp('xmp:CreatorTool="Adobe Photoshop 27.1"')),
  ])
  assert.deepEqual((await inspect(bytes)).signals, [])
})

test('finds location, camera, serial number, author and date', async () => {
  const result = await inspect(jpegWith(await fixture('plain.jpg'), [exifSegment()]))
  const found = Object.fromEntries(result.privateData.map(({ label, detail }) => [label, detail]))
  assert.equal(found['Local'], '-23.55056, -46.63333')
  assert.equal(found['Aparelho'], 'Canon EOS R6')
  assert.equal(found['Número de série'], 'SERIE-0123456')
  assert.equal(found['Autor'], 'Maria Teste')
  assert.equal(found['Data e hora'], '2026:10:12 18:42:07')
})

test('refuses what it does not know and what is cut short', async () => {
  await assert.rejects(inspect(new TextEncoder().encode('isto não é imagem')), {
    code: 'unsupported',
  })
  await assert.rejects(inspect(new Uint8Array(0)), { code: 'unsupported' })
  const png = await fixture('plain.png')
  await assert.rejects(inspect(png.subarray(0, 60)), { code: 'unreadable' })
  const video = await fixture('plain.mp4')
  await assert.rejects(inspect(video.subarray(0, video.length - 20)), { code: 'unreadable' })
})

test('finds the prompt where Stable Diffusion and ComfyUI put it in JPEG', async () => {
  const plain = await fixture('plain.jpg')
  const comment = 'gato astronauta\nSteps: 30, Sampler: Euler a, CFG scale: 7'
  const cases: [string, string][] = [
    [comment, 'Stable Diffusion'],
    ['workflow:{"nodes":[]}', 'ComfyUI'],
  ]
  for (const [text, tool] of cases) {
    const result = await inspect(jpegWith(plain, [textExif(text)]))
    assert.equal(result.signals[0]?.tool, tool)
    assert.equal(result.privateData[0]?.kind, 'prompt')
  }
})

test('a reference given to a generator is not part of the result, and loops end', () => {
  const ai = (relationship: string) =>
    readManifests({
      active_manifest: 'a',
      manifests: {
        a: { ingredients: [{ relationship, active_manifest: 'b' }] },
        b: {
          assertions: [
            {
              label: 'c2pa.actions.v2',
              data: {
                actions: [
                  { action: 'c2pa.created', digitalSourceType: `${DST}trainedAlgorithmicMedia` },
                ],
              },
            },
          ],
          ingredients: [{ relationship: 'parentOf', active_manifest: 'a' }],
        },
      },
    }).map(({ level }) => level)
  assert.deepEqual(ai('inputTo'), [])
  assert.deepEqual(ai('parentOf'), ['created'])
  assert.deepEqual(ai('componentOf'), ['composite'])
})

test('a hostile XMP does not hold the reader', () => {
  const size = 200_000
  const cases = [
    'a'.repeat(size),
    '<a:Make '.repeat(size / 8),
    '<a:Make>'.repeat(size / 8),
    `<a:Make>${'<'.repeat(size)}</a:Make>`,
    `<a:DigitalSourceType>${'/'.repeat(size)}x</a:DigitalSourceType>`,
  ]
  const start = performance.now()
  for (const text of cases) {
    xmpValue(text, 'Make')
    sourceType(xmpValue(text, 'DigitalSourceType') ?? '')
  }
  // It takes a few milliseconds. When the time grew with the square of the size, it took minutes.
  assert.ok(performance.now() - start < 2000)
})

test('an empty XMP element does not hide the one with the value', () => {
  assert.equal(xmpValue('<a:Make/><a:Make><b>Canon</b></a:Make>', 'Make'), 'Canon')
  assert.equal(xmpValue('<a:Make rdf:resource="Canon"/>', 'Make'), 'Canon')
  assert.equal(xmpValue('<a:Make rdf:resource="Canon"></a:Make>', 'Make'), 'Canon')
  assert.equal(xmpValue('<a:Maker>Nikon</a:Maker>', 'Make'), null)
})

test('many compressed texts cannot fill the memory', async () => {
  const body = deflateSync(Buffer.alloc(3_900_000, 97))
  const chunks = Array.from({ length: 8 }, (_, index): [string, Buffer] => [
    'zTXt',
    Buffer.concat([Buffer.from(`k${index}\0\0`), body]),
  ])
  const plain = await fixture('plain.png')
  await assert.rejects(inspect(pngWith(plain, chunks)), { code: 'unreadable' })
  assert.equal((await inspect(pngWith(plain, chunks.slice(0, 2)))).level, 'none')
})

test('only the name of a generator is a hint, not a word that contains it', async () => {
  const plain = await fixture('plain.png')
  const signals = async (software: string) =>
    (await inspect(pngWith(plain, [['tEXt', Buffer.from(`Software\0${software}`)]]))).signals
  for (const name of [
    'Editor de imagen 2.0',
    'Inkling 3',
    'Randall Editor',
    'Ideograma',
    'OpenAir Photo',
    'Sorano',
  ]) {
    assert.deepEqual(await signals(name), [], name)
  }
  for (const name of [
    'Midjourney',
    'DALL-E 3',
    'OpenAI',
    'Adobe_Firefly',
    'StableDiffusionXL',
    'KlingAI',
    'RunwayML',
    'Sora2',
    'Google Imagen',
    'imagen-4.0-generate',
    'Flux.1',
  ]) {
    assert.equal((await signals(name))[0]?.level, 'hint', name)
  }
})

test('the date inside a video is private data', async () => {
  const bytes = await fixture('plain.mp4')
  const at = Buffer.from(bytes).indexOf('mvhd') + 8
  new DataView(bytes.buffer, bytes.byteOffset).setUint32(at, 3_874_675_327)
  const dates = (await inspect(bytes)).privateData.filter(({ kind }) => kind === 'dates')
  assert.deepEqual(dates, [
    { kind: 'dates', label: 'Data e hora', detail: '2026-10-12T18:42:07.000Z' },
  ])
})

test('a few empty bytes after the last box of a video are not a cut file', async () => {
  const bytes = await fixture('plain.mp4')
  const ending = (...end: number[]) => new Uint8Array([...bytes, ...end])
  assert.equal((await inspect(ending(0, 0, 0, 0))).format, 'mp4')
  await assert.rejects(inspect(ending(0, 0, 1, 0)), { code: 'unreadable' })
})

test('refuses a JPEG cut before the image and a cut WebP', async () => {
  const jpeg = await fixture('plain.jpg')
  await assert.rejects(inspect(jpeg.subarray(0, 100)), { code: 'unreadable' })
  // Everything that is read comes before the image, so nothing is missing here.
  assert.equal((await inspect(jpeg.subarray(0, 1200))).level, 'none')
  const webp = await fixture('plain.webp')
  await assert.rejects(inspect(webp.subarray(0, 600)), { code: 'unreadable' })
})
