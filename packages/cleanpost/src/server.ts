import { createHash, timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { buffer } from 'node:stream/consumers'
import { ReadableStream } from 'node:stream/web'
import {
  check,
  clean,
  CheckError,
  RULES,
  TRUST_LIST_DATE,
  type Answers,
  type NetworkId,
} from './node.ts'
import { openapi } from './openapi.ts'

const { version } = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
) as { version: string }

export const DEFAULT_MAX_BYTES = 100 * 1024 * 1024

const STATUS: Record<CheckError['code'], number> = {
  unsupported: 415,
  unreadable: 422,
  signed: 409,
  'too-large': 413,
}

class BadRequest extends Error {}

const json = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
  })

const fail = (status: number, code: string, message: string) =>
  json({ error: { code, message } }, status)

function pick<T extends string>(name: string, value: string | null, allowed: readonly T[]) {
  if (value === null || value === '') return undefined
  if (!allowed.includes(value as T)) {
    throw new BadRequest(`${name} deve ser um destes: ${allowed.join(', ')}.`)
  }
  return value as T
}

const bool = (name: string, value: string | null) => {
  const text = pick(name, value, ['true', 'false'] as const)
  return text === undefined ? undefined : text === 'true'
}

/** Answers and networks, from the query string or from form fields. */
export function readOptions(get: (name: string) => string | null): {
  answers: Answers
  networks: NetworkId[]
} {
  const answers: Answers = {}
  const ai = pick('ai', get('ai'), ['created', 'edited', 'minor', 'none'] as const)
  const realistic = bool('realistic', get('realistic'))
  const aiPerson = bool('aiPerson', get('aiPerson'))
  if (ai !== undefined) answers.ai = ai
  if (realistic !== undefined) answers.realistic = realistic
  if (aiPerson !== undefined) answers.aiPerson = aiPerson
  const known = RULES.map((rule) => rule.id)
  const networks = (get('networks') ?? '')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean)
    .map((name) => pick('networks', name, known)!)
  return { answers, networks }
}

async function readFile(request: Request, limit: number) {
  const query = new URL(request.url).searchParams
  const tooLarge = () =>
    new CheckError('too-large', `O arquivo passa do limite de ${Math.floor(limit / 1048576)} MB.`)
  if (Number(request.headers.get('content-length') ?? 0) > limit) throw tooLarge()
  if (!request.body) throw new BadRequest('Envie o arquivo no corpo do pedido.')

  const parts: Uint8Array[] = []
  let size = 0
  for await (const part of request.body as unknown as AsyncIterable<Uint8Array>) {
    size += part.length
    // The declared length can be missing or false, so count what really arrives.
    if (size > limit) throw tooLarge()
    parts.push(part)
  }
  const body = Buffer.concat(parts)
  if (!body.length) throw new BadRequest('Envie o arquivo no corpo do pedido.')

  const type = request.headers.get('content-type') ?? ''
  if (!type.startsWith('multipart/form-data')) {
    return { bytes: new Uint8Array(body), options: readOptions((name) => query.get(name)) }
  }
  let form: FormData
  try {
    form = await new Response(body, { headers: { 'content-type': type } }).formData()
  } catch {
    throw new BadRequest('O formulário está incompleto.')
  }
  const file = form.get('file')
  if (!(file instanceof Blob)) throw new BadRequest('Envie o arquivo no campo "file".')
  const field = (name: string) => {
    const value = form.get(name)
    return typeof value === 'string' ? value : query.get(name)
  }
  return { bytes: new Uint8Array(await file.arrayBuffer()), options: readOptions(field) }
}

export interface HandlerOptions {
  maxBytes?: number
  /** When set, checking and cleaning need `Authorization: Bearer <key>`. */
  apiKey?: string | undefined
}

const digest = (text: string) => createHash('sha256').update(text).digest()

/** What answers without the key: the state of the service and its description. */
const OPEN = new Set(['GET /v1/health', 'GET /openapi.json'])

/** The HTTP API, as a plain function. It keeps nothing and makes no requests. */
export function createHandler(options: HandlerOptions = {}) {
  const limit = options.maxBytes ?? DEFAULT_MAX_BYTES
  const expected = options.apiKey ? digest(`Bearer ${options.apiKey}`) : null
  return async (request: Request): Promise<Response> => {
    const { pathname, origin } = new URL(request.url)
    const route = `${request.method} ${pathname.replace(/\/+$/, '')}`
    const allowed =
      !expected || timingSafeEqual(digest(request.headers.get('authorization') ?? ''), expected)
    try {
      if (!allowed && !OPEN.has(route)) {
        return fail(401, 'unauthorized', 'Chave ausente ou errada.')
      }
      switch (route) {
        case 'GET /v1/health':
          return json({ ok: true, version, trustList: TRUST_LIST_DATE })
        case 'GET /v1/rules':
          return json({ rules: RULES })
        case 'GET /openapi.json':
          return json(openapi(origin, version))
        case 'POST /v1/check': {
          const { bytes, options: given } = await readFile(request, limit)
          return json(await check(bytes, given.answers, { networks: given.networks }))
        }
        case 'POST /v1/clean': {
          const { bytes } = await readFile(request, limit)
          const result = await clean(bytes)
          return new Response(result.bytes as Uint8Array<ArrayBuffer>, {
            headers: {
              'content-type': result.after.mimeType,
              'cache-control': 'no-store',
              'x-content-type-options': 'nosniff',
              'x-cleanpost-removed': [...new Set(result.removed.map(({ kind }) => kind))].join(','),
              'x-cleanpost-ai': result.after.level,
            },
          })
        }
      }
      return fail(404, 'not-found', 'Endereço não encontrado. Veja /openapi.json.')
    } catch (error) {
      if (error instanceof BadRequest) return fail(400, 'bad-request', error.message)
      if (error instanceof CheckError) return fail(STATUS[error.code], error.code, error.message)
      console.error(error)
      return fail(500, 'internal', 'Algo falhou do nosso lado.')
    }
  }
}

/** How long to discard what still comes after a refusal. */
const LAST_SECONDS = 5000

const LOCAL = new Set(['127.0.0.1', 'localhost', '[::1]'])

/** Serves the API. On this computer only, unless another host is asked for. */
export function serve({
  port = 4170,
  host = '127.0.0.1',
  ...options
}: HandlerOptions & {
  port?: number
  host?: string
} = {}): Promise<Server> {
  const handle = createHandler(options)
  const onlyLocal = LOCAL.has(host)
  const server = createServer(async (incoming, outgoing) => {
    const name = (incoming.headers.host ?? '').replace(/:\d+$/, '')
    // Without this, a web page could point its own domain here and use the API.
    if (onlyLocal && !LOCAL.has(name)) {
      outgoing.writeHead(403).end()
      return
    }
    const headers = new Headers()
    for (const [key, value] of Object.entries(incoming.headers)) {
      if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(', ') : value)
    }
    let response: Response
    try {
      // Stopping in the middle must not close the connection, or the answer would be lost.
      const body = ReadableStream.from(incoming.iterator({ destroyOnReturn: false }))
      const hasBody = incoming.method !== 'GET' && incoming.method !== 'HEAD'
      response = await handle(
        new Request(new URL(incoming.url ?? '/', `http://${incoming.headers.host}`), {
          method: incoming.method ?? 'GET',
          headers,
          ...(hasBody && { body, duplex: 'half' }),
        } as RequestInit),
      )
    } catch {
      response = fail(400, 'bad-request', 'Pedido inválido.')
    }
    outgoing.writeHead(response.status, Object.fromEntries(response.headers))
    outgoing.end(response.body ? await buffer(response.body as never) : undefined)
    if (incoming.complete) return
    // Who is still sending only reads the answer if the connection stays open for a while.
    incoming.resume()
    const timer = setTimeout(() => incoming.destroy(), LAST_SECONDS)
    incoming.once('close', () => clearTimeout(timer))
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, () => resolve(server))
  })
}
