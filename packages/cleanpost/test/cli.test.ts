import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { access, copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { installQuickAction, removeQuickAction } from '../src/finder.ts'
import { check, htmlReport } from '../src/node.ts'
import { exifSegment, fixture, jpegWith, pngWith } from './build.ts'

const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url))
const FIXTURES = fileURLToPath(new URL('fixtures/', import.meta.url))

const run = (...args: string[]) =>
  new Promise<{ code: number; out: string; err: string }>((resolve) => {
    execFile(
      process.execPath,
      [CLI, ...args],
      { env: { ...process.env, NO_COLOR: '1' } },
      (error, out, err) => resolve({ code: error ? Number(error.code) : 0, out, err }),
    )
  })

async function folder(t: TestContext) {
  const path = await mkdtemp(join(tmpdir(), 'oryns-cleanpost-'))
  t.after(() => rm(path, { recursive: true, force: true }))
  return path
}

test('prints the table and leaves with 0 when all is well', async () => {
  const { code, out } = await run(join(FIXTURES, 'created.jpg'), '--ia', 'criou', '--real', 'sim')
  assert.equal(code, 0)
  assert.match(out, /Instagram\s+provável\s+DECLARE\s+is_ai_generated/)
})

test('leaves with 1 when file and answer disagree, 2 when it cannot work', async () => {
  assert.equal((await run(join(FIXTURES, 'edited.jpg'), '--ia', 'não')).code, 1)
  assert.equal((await run('nao-existe.jpg')).code, 2)
  const wrong = await run(join(FIXTURES, 'plain.jpg'), '--ia', 'talvez')
  assert.equal(wrong.code, 2)
  assert.match(wrong.err, /--ia aceita: criou, editou, retoque, nao/)
})

test('reads a folder and prints JSON', async () => {
  const { out } = await run(FIXTURES, '--json', '--ia', 'criou', '--real', 'nao')
  const items = JSON.parse(out)
  assert.equal(items.length, 9)
  assert.ok(items.every((item: { report?: object }) => item.report))
})

test('cleans to a new file and never overwrites', async (t) => {
  const path = join(await folder(t), 'foto.jpg')
  await writeFile(path, jpegWith(await fixture('plain.jpg'), [exifSegment()]))
  const first = await run('limpar', path)
  assert.equal(first.code, 0)
  assert.match(first.out, /foto\.limpo\.jpg: saiu local, aparelho/)
  const second = await run('limpar', path)
  assert.equal(second.code, 2)
  assert.match(second.err, /já existe/)
})

test('the HTML report escapes what comes from the file', async () => {
  const report = await check(await fixture('plain.jpg'), { ai: 'none' })
  const html = htmlReport([{ name: '<img src=x onerror=alert(1)>.jpg', report }])
  assert.ok(!html.includes('<img'))
  assert.ok(html.includes('&lt;img'))
})

test('the Finder action is a valid workflow and can be removed', async (t) => {
  const path = await folder(t)
  const target = await installQuickAction("/pasta com 'aspas' & espaço/cli.js", path)
  const wflow = join(target, 'Contents', 'document.wflow')
  assert.match(await readFile(wflow, 'utf8'), /finder-abrir "\$@"/)
  if (process.platform === 'darwin') {
    for (const file of [wflow, join(target, 'Contents', 'Info.plist')]) {
      await new Promise<void>((resolve, reject) =>
        execFile('plutil', ['-lint', file], (error) => (error ? reject(error) : resolve())),
      )
    }
  }
  assert.equal(await removeQuickAction(path), true)
  await assert.rejects(access(target))
  assert.equal(await removeQuickAction(path), false)
})

test('a file that fails does not stop the others', async (t) => {
  const path = await folder(t)
  await writeFile(join(path, 'a.png'), 'quebrado')
  await copyFile(join(FIXTURES, 'plain.jpg'), join(path, 'b.jpg'))
  const { code, out, err } = await run(path, '--ia', 'nao')
  assert.equal(code, 2)
  assert.match(out, /b\.jpg/)
  assert.match(err, /a\.png: Formato não reconhecido/)
})

test('leaves with 1 when someone has to look: a prompt with "no AI", or no answer', async (t) => {
  const path = join(await folder(t), 'gato.png')
  await writeFile(
    path,
    pngWith(await fixture('plain.png'), [['tEXt', Buffer.from('parameters\0gato')]]),
  )
  assert.equal((await run(path, '--ia', 'nao')).code, 1)
  assert.equal((await run(join(FIXTURES, 'plain.jpg'))).code, 1)
  assert.equal((await run(join(FIXTURES, 'plain.jpg'), '--ia', 'nao')).code, 0)
})

const skip = process.platform === 'win32'
test('in the Finder, a file that fails does not stop the others', { skip }, async (t) => {
  const home = await folder(t)
  // Stand-ins for the two Mac programs: one answers the question, the other opens nothing.
  await writeFile(join(home, 'osascript'), '#!/bin/sh\necho "Não usei IA"\n', { mode: 0o755 })
  await writeFile(join(home, 'open'), '#!/bin/sh\n', { mode: 0o755 })
  await writeFile(join(home, 'a.gif'), 'GIF89a, não é aceito')
  const args = [CLI, 'finder-abrir', join(home, 'a.gif'), join(FIXTURES, 'plain.jpg')]
  const env = { ...process.env, HOME: home, PATH: `${home}:${process.env.PATH}` }
  await promisify(execFile)(process.execPath, args, { env })
  const html = await readFile(
    join(home, 'Library', 'Caches', 'oryns-cleanpost', 'relatorio.html'),
    'utf8',
  )
  assert.match(html, /plain\.jpg/)
  assert.match(html, /a\.gif<\/h2><p>Formato não reconhecido/)
})
