import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { after, before, test } from 'node:test'
import { serve } from 'oryns-cleanpost/server'

// Runs the built node against the real API, with the few n8n helpers it uses.
const require = createRequire(import.meta.url)
const { OrynsCleanPost } = require('../dist/nodes/OrynsCleanPost/OrynsCleanPost.node.js')
const { OrynsCleanPostApi } = require('../dist/credentials/OrynsCleanPostApi.credentials.js')
const fixture = (name) =>
  readFile(new URL(`../../cleanpost/test/fixtures/${name}`, import.meta.url))
const KEY = 'test-key'

let server
let baseUrl
before(async () => {
  server = await serve({ port: 0, apiKey: KEY })
  baseUrl = `http://127.0.0.1:${server.address().port}/`
})
after(() => server.close())

function run(files, parameters, { apiKey = KEY, continueOnFail = false } = {}) {
  const defaults = { binaryField: 'data', ai: '', networks: [], simplify: true }
  const values = { ...defaults, ...parameters }
  const items = files.map((bytes, n) => ({
    json: { n },
    binary: { data: { bytes, fileName: `${n}.jpg`, mimeType: 'image/jpeg' } },
  }))
  const context = {
    getInputData: () => items,
    getNode: () => ({ name: 'Oryns CleanPost', type: 'orynsCleanPost', typeVersion: 1 }),
    getNodeParameter: (name) => {
      assert.ok(name in values, `unexpected parameter ${name}`)
      return values[name]
    },
    getCredentials: async () => ({ baseUrl, apiKey }),
    continueOnFail: () => continueOnFail,
    helpers: {
      assertBinaryData: (index, field) => items[index].binary[field],
      getBinaryDataBuffer: async (index, field) => items[index].binary[field].bytes,
      prepareBinaryData: async (bytes, fileName, mimeType) => ({ bytes, fileName, mimeType }),
      httpRequestWithAuthentication: async (_name, options) => {
        const url = new URL(options.url)
        for (const [key, value] of Object.entries(options.qs ?? {}))
          url.searchParams.set(key, value)
        const response = await fetch(url, {
          method: options.method,
          body: options.body,
          headers: { ...options.headers, authorization: `Bearer ${apiKey}` },
        })
        if (!response.ok) {
          const { error } = await response.json()
          throw Object.assign(new Error(error.message), { httpCode: String(response.status) })
        }
        if (options.encoding !== 'arraybuffer') return response.json()
        return { body: await response.arrayBuffer(), headers: Object.fromEntries(response.headers) }
      },
    },
  }
  return new OrynsCleanPost().execute.call(context)
}

test('checks every item and returns one flat entry per network', async () => {
  const files = [await fixture('created.jpg'), await fixture('plain.jpg')]
  const [output] = await run(files, {
    operation: 'check',
    ai: 'created',
    realistic: true,
    aiPerson: false,
    networks: ['instagram', 'tiktok'],
  })
  assert.equal(output.length, 2)
  assert.deepEqual(Object.keys(output[0].json.networks), ['instagram', 'tiktok'])
  assert.equal(output[0].json.networks.instagram.value, true)
  assert.equal(output[0].json.aiInFile, 'created')
  assert.equal(output[1].json.aiInFile, 'none')
  assert.deepEqual(output[1].pairedItem, { item: 1 })
  assert.ok(output[0].binary.data)
})

test('returns the whole report when simplify is off', async () => {
  const [[{ json }]] = await run([await fixture('created.jpg')], {
    operation: 'check',
    simplify: false,
  })
  assert.ok(json.inspection.signals.length)
  assert.equal(json.needsReview, true)
})

test('removes private data and keeps the file usable', async () => {
  const original = await fixture('plain.jpg')
  const [[item]] = await run([original], { operation: 'clean' })
  assert.ok(Array.isArray(item.json.removed))
  assert.deepEqual([...item.binary.data.bytes.subarray(0, 2)], [0xff, 0xd8])
  assert.equal(item.json.n, 0)
})

test('reports a refused key, a signed file and a wrong file', async () => {
  const bytes = await fixture('created.jpg')
  await assert.rejects(run([bytes], { operation: 'check' }, { apiKey: 'wrong' }))
  await assert.rejects(run([bytes], { operation: 'clean' }))
  const [[item]] = await run(
    [Buffer.from('not an image')],
    { operation: 'check' },
    { continueOnFail: true },
  )
  assert.ok(item.json.error)
})

test('the credential sends no header value without a key', () => {
  const { properties } = new OrynsCleanPostApi().authenticate
  assert.match(properties.headers.Authorization, /apiKey \?/)
})
