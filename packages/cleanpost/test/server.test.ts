import assert from 'node:assert/strict'
import { request } from 'node:http'
import type { AddressInfo } from 'node:net'
import { ReadableStream } from 'node:stream/web'
import { test } from 'node:test'
import { createHandler, serve } from '../src/server.ts'
import { exifSegment, fixture, jpegWith } from './build.ts'

const handle = createHandler({ maxBytes: 300_000 })
const post = (path: string, body: BodyInit) =>
  handle(
    new Request(`http://localhost${path}`, { method: 'POST', body, duplex: 'half' } as RequestInit),
  )
const blob = (bytes: Uint8Array) => new Blob([bytes as Uint8Array<ArrayBuffer>])

test('checks a raw body and a form', async () => {
  const bytes = await fixture('created.jpg')
  const raw = await post('/v1/check?ai=created&realistic=true&networks=instagram', blob(bytes))
  assert.equal(raw.status, 200)
  const report = await raw.json()
  assert.equal(report.networks.length, 1)
  assert.equal(report.networks[0].field.value, true)

  const form = new FormData()
  form.set('file', blob(bytes), 'foto.jpg')
  form.set('ai', 'created')
  form.set('realistic', 'true')
  form.set('networks', 'instagram')
  assert.deepEqual(await (await post('/v1/check', form)).json(), report)
})

test('cleans, and says what left', async () => {
  const bytes = jpegWith(await fixture('plain.jpg'), [exifSegment()])
  const response = await post('/v1/clean', blob(bytes))
  assert.equal(response.headers.get('content-type'), 'image/jpeg')
  assert.equal(response.headers.get('x-cleanpost-removed'), 'location,device,author,dates')
  assert.ok((await response.arrayBuffer()).byteLength < bytes.length)
})

test('each problem has its own status', async () => {
  const cases: [string, BodyInit, number, string][] = [
    ['/v1/check', 'não é imagem, é só um texto', 415, 'unsupported'],
    ['/v1/check?ai=talvez', blob(await fixture('plain.jpg')), 400, 'bad-request'],
    ['/v1/check?networks=orkut', blob(await fixture('plain.jpg')), 400, 'bad-request'],
    ['/v1/check', '', 400, 'bad-request'],
    ['/v1/check', blob(new Uint8Array(300_001)), 413, 'too-large'],
    ['/v1/clean', blob(await fixture('created.jpg')), 409, 'signed'],
    ['/v1/nada', 'x', 404, 'not-found'],
  ]
  for (const [path, body, status, code] of cases) {
    const response = await post(path, body)
    assert.equal(response.status, status, path)
    assert.equal((await response.json()).error.code, code, path)
  }
})

test('describes itself', async () => {
  const get = async (path: string) => (await handle(new Request(`http://localhost${path}`))).json()
  assert.equal((await get('/v1/health')).ok, true)
  assert.equal((await get('/v1/rules')).rules.length, 8)
  assert.ok((await get('/openapi.json')).paths['/v1/check'])
})

test('the local server refuses other host names', async (t) => {
  const server = await serve({ port: 0 })
  t.after(() => server.close())
  const { port } = server.address() as AddressInfo
  assert.equal((await fetch(`http://127.0.0.1:${port}/v1/health`)).status, 200)
  const status = await new Promise((resolve, reject) => {
    request(
      { port, host: '127.0.0.1', path: '/v1/health', headers: { host: 'mau.example' } },
      (response) => {
        response.resume()
        resolve(response.statusCode)
      },
    )
      .once('error', reject)
      .end()
  })
  assert.equal(status, 403)
  const sent = await fetch(`http://127.0.0.1:${port}/v1/check?ai=none`, {
    method: 'POST',
    body: blob(await fixture('plain.png')),
  })
  assert.equal((await sent.json()).inspection.format, 'png')
})

test('asks for the key when there is one', async () => {
  const locked = createHandler({ apiKey: 'segredo' })
  const send = async (headers: Record<string, string>) =>
    locked(
      new Request('http://localhost/v1/check?ai=none', {
        method: 'POST',
        headers,
        body: blob(await fixture('plain.png')),
      }),
    )
  assert.equal((await send({})).status, 401)
  assert.equal((await send({ authorization: 'Bearer errado' })).status, 401)
  assert.equal((await send({ authorization: 'Bearer segredo' })).status, 200)
  assert.equal((await locked(new Request('http://localhost/v1/rules'))).status, 401)
  assert.equal((await locked(new Request('http://localhost/v1/health'))).status, 200)
})

test('who is still sending gets the reason, and not a broken connection', async (t) => {
  const server = await serve({ port: 0, maxBytes: 1_000_000, apiKey: 'segredo' })
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/check`
  const part = new Uint8Array(1_000_000)
  const stream = () => ReadableStream.from(Array.from({ length: 20 }, () => part))
  const send = async (key: string, body: BodyInit) => {
    const headers = { authorization: `Bearer ${key}` }
    const init = { method: 'POST', headers, body, duplex: 'half' } as RequestInit
    const response = await fetch(url, init)
    await response.text()
    return response.status
  }
  for (let round = 0; round < 5; round++) {
    assert.equal(await send('segredo', new Uint8Array(20_000_000)), 413)
    assert.equal(await send('segredo', stream() as unknown as BodyInit), 413)
    assert.equal(await send('errado', new Uint8Array(20_000_000)), 401)
  }
})
