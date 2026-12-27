#!/usr/bin/env node
import { readdir, readFile, realpath, stat, writeFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { fileURLToPath } from 'node:url'
import { parseArgs, styleText } from 'node:util'
import { askWithDialogs, installQuickAction, openReport, removeQuickAction } from './finder.ts'
import {
  check,
  clean,
  htmlReport,
  RULES,
  type Answers,
  type NetworkId,
  type Report,
} from './node.ts'
import { printReport } from './print.ts'
import { serve } from './server.ts'

const HELP = `Confira o rótulo de IA antes de publicar.

  cleanpost <arquivo ou pasta...>   mostra os sinais e o que declarar em cada rede
  cleanpost limpar <arquivo...>     tira local, aparelho, autor e prompt; mantém o que diz sobre IA
  cleanpost servir                  abre a API neste computador
  cleanpost finder                  põe "Conferir rótulo de IA" no menu do Finder
  cleanpost regras                  lista as regras, com fonte e data

Respostas
  --ia criou|editou|retoque|nao     como a IA participou
  --real sim|nao                    dá para confundir com algo real?
  --pessoa sim|nao                  mostra uma pessoa feita por IA?

Opções
  --redes instagram,tiktok          só estas redes
  --json                            saída em JSON
  --html <arquivo>                  salva o relatório como página
  --saida <arquivo>                 onde salvar o arquivo limpo
  --porta 4170  --endereco 0.0.0.0  onde a API escuta
  --remover                         com "finder", desfaz a instalação

A variável CLEANPOST_CHAVE faz a API exigir "Authorization: Bearer <chave>".

Sai com 0 se está tudo certo, 1 se alguém precisa olhar e 2 se algo falhou.`

const MEDIA = new Set(['.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif', '.avif', '.mp4', '.mov'])
const MAX_BYTES = 1024 ** 3

class UsageError extends Error {}

function choose<T>(name: string, value: string | undefined, options: Record<string, T>) {
  if (value === undefined) return undefined
  const key = value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
  if (!Object.hasOwn(options, key)) {
    throw new UsageError(`--${name} aceita: ${Object.keys(options).join(', ')}.`)
  }
  return options[key]!
}

const AI = { criou: 'created', editou: 'edited', retoque: 'minor', nao: 'none' } as const
const YES_NO = { sim: true, nao: false }

async function expand(paths: string[]): Promise<string[]> {
  const files: string[] = []
  for (const path of paths) {
    const info = await stat(path).catch(() => {
      throw new UsageError(`Não achei ${path}.`)
    })
    if (!info.isDirectory()) files.push(path)
    else {
      const inside = await readdir(path, { recursive: true, withFileTypes: true })
      for (const entry of inside) {
        if (entry.isFile() && MEDIA.has(extname(entry.name).toLowerCase())) {
          files.push(join(entry.parentPath, entry.name))
        }
      }
    }
  }
  if (!files.length) throw new UsageError('Nenhuma imagem ou vídeo encontrado.')
  return files.sort()
}

async function read(path: string): Promise<Uint8Array> {
  if ((await stat(path)).size > MAX_BYTES) throw new Error('O arquivo passa de 1 GB.')
  return new Uint8Array(await readFile(path))
}

async function ask(): Promise<Answers> {
  const terminal = createInterface({ input: process.stdin, output: process.stderr })
  const question = async (text: string, max: number) => {
    for (;;) {
      const number = Number(await terminal.question(text))
      if (Number.isInteger(number) && number >= 1 && number <= max) return number
    }
  }
  try {
    const ai = await question(
      'Como a IA participou?\n  1. Criou o conteúdo\n  2. Editou uma parte importante\n  3. Só um retoque pequeno\n  4. Não usei IA\n> ',
      4,
    )
    const answers: Answers = { ai: (['created', 'edited', 'minor', 'none'] as const)[ai - 1]! }
    if (ai < 3) {
      answers.realistic =
        (await question('Dá para confundir com algo real?\n  1. Sim\n  2. Não\n> ', 2)) === 1
    }
    return answers
  } finally {
    terminal.close()
  }
}

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      ia: { type: 'string' },
      real: { type: 'string' },
      pessoa: { type: 'string' },
      redes: { type: 'string' },
      json: { type: 'boolean' },
      html: { type: 'string' },
      saida: { type: 'string' },
      porta: { type: 'string' },
      endereco: { type: 'string' },
      remover: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
  })
  const [command, ...rest] = positionals
  if (values.version) {
    const file = new URL('../package.json', import.meta.url)
    console.log((JSON.parse(await readFile(file, 'utf8')) as { version: string }).version)
    return 0
  }
  if (values.help || !command) {
    console.log(HELP)
    return values.help ? 0 : 2
  }

  if (command === 'regras') {
    if (values.json) console.log(JSON.stringify(RULES, null, 2))
    else {
      for (const rule of RULES) {
        console.log(styleText('bold', rule.name), `(revisada em ${rule.reviewedAt})`)
        for (const { title, url } of rule.sources) console.log(`  ${title}\n  ${url}`)
      }
    }
    return 0
  }

  if (command === 'servir') {
    const port = Number(values.porta ?? 4170)
    if (!Number.isInteger(port) || port < 0 || port > 65535) throw new UsageError('Porta inválida.')
    const host = values.endereco ?? '127.0.0.1'
    const apiKey = process.env.CLEANPOST_CHAVE || undefined
    const server = await serve({ port, host, apiKey })
    const address = server.address()
    const real = typeof address === 'object' && address ? address.port : port
    console.log(`API no ar em http://${host}:${real}`)
    console.log(`Descrição em http://${host}:${real}/openapi.json`)
    if (!apiKey && host !== '127.0.0.1' && host !== 'localhost') {
      console.error(
        'Aviso: a API está aberta para a rede. Defina CLEANPOST_CHAVE para exigir chave.',
      )
    }
    const stop = () => server.close(() => process.exit(0))
    process.once('SIGINT', stop).once('SIGTERM', stop)
    return new Promise(() => {})
  }

  if (command === 'finder') {
    if (process.platform !== 'darwin') throw new UsageError('O Finder só existe no Mac.')
    if (values.remover) {
      console.log((await removeQuickAction()) ? 'Removido do Finder.' : 'Não estava instalado.')
      return 0
    }
    const cli = await realpath(fileURLToPath(import.meta.url))
    if (/[/\\](_npx|dlx)[/\\-]/.test(cli)) {
      throw new UsageError(
        'Instale antes com "npm install -g", como explica o README. O npx usa uma pasta temporária.',
      )
    }
    console.log(`Pronto: ${await installQuickAction(cli)}`)
    console.log('No Finder, clique com o botão direito num arquivo e abra "Ações Rápidas".')
    return 0
  }

  if (command === 'finder-abrir') {
    const answers = await askWithDialogs()
    if (!answers) return 0
    const items = []
    for (const path of await expand(rest)) {
      const name = basename(path)
      try {
        items.push({ name, report: await check(await read(path), answers) })
      } catch (error) {
        items.push({ name, error: (error as Error).message })
      }
    }
    await openReport(htmlReport(items))
    return 0
  }

  if (command === 'limpar') {
    if (!rest.length) throw new UsageError('Diga qual arquivo limpar.')
    const files = await expand(rest)
    if (values.saida && files.length > 1) throw new UsageError('--saida serve para um arquivo só.')
    let failed = false
    for (const path of files) {
      try {
        const result = await clean(await read(path))
        const extension = extname(path)
        const target =
          values.saida ?? `${path.slice(0, path.length - extension.length)}.limpo${extension}`
        await writeFile(target, result.bytes, { flag: 'wx' })
        const removed = [...new Set(result.removed.map(({ label }) => label.toLowerCase()))]
        console.log(
          `${target}: ${removed.length ? `saiu ${removed.join(', ')}` : 'nada para tirar'}.`,
        )
        for (const note of result.notes) console.log(`  ${note}`)
      } catch (error) {
        failed = true
        const exists = (error as NodeJS.ErrnoException).code === 'EEXIST'
        console.error(
          `${path}: ${exists ? 'o arquivo de saída já existe.' : (error as Error).message}`,
        )
      }
    }
    return failed ? 2 : 0
  }

  const files = await expand(positionals)
  let answers: Answers = {}
  const ai = choose('ia', values.ia, AI)
  const realistic = choose('real', values.real, YES_NO)
  const aiPerson = choose('pessoa', values.pessoa, YES_NO)
  if (ai !== undefined) answers.ai = ai
  if (realistic !== undefined) answers.realistic = realistic
  if (aiPerson !== undefined) answers.aiPerson = aiPerson
  const known = Object.fromEntries(RULES.map(({ id }) => [id, id])) as Record<string, NetworkId>
  const networks = values.redes
    ?.split(',')
    .filter(Boolean)
    .map((name) => choose('redes', name.trim(), known)!)
  const interactive = process.stdin.isTTY && process.stderr.isTTY && !values.json
  if (ai === undefined && files.length === 1 && interactive)
    answers = { ...answers, ...(await ask()) }

  const items: { file: string; report?: Report; error?: string }[] = []
  for (const file of files) {
    try {
      items.push({
        file,
        report: await check(await read(file), answers, networks ? { networks } : {}),
      })
    } catch (error) {
      items.push({ file, error: (error as Error).message })
    }
  }
  if (values.json) console.log(JSON.stringify(items, null, 2))
  else {
    for (const { file, report, error } of items) {
      if (report) console.log(`${printReport(file, report)}\n`)
      else console.error(`${file}: ${error}\n`)
    }
  }
  if (values.html) {
    const done = items.flatMap(({ file, report }) => (report ? [{ name: file, report }] : []))
    await writeFile(values.html, htmlReport(done))
    console.error(`Relatório salvo em ${values.html}`)
  }
  if (items.some(({ error }) => error)) return 2
  return items.some(({ report }) => report?.needsReview) ? 1 : 0
}

try {
  process.exitCode = await main()
} catch (error) {
  const known =
    error instanceof UsageError || (error as { code?: string }).code?.startsWith('ERR_PARSE_ARGS')
  console.error(known ? (error as Error).message : error)
  process.exitCode = 2
}
