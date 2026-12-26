import assert from 'node:assert/strict'
import { test } from 'node:test'
import { advise, check, inspect, RULES, type NetworkId, type Report } from '../src/node.ts'
import { fixture, pngWith } from './build.ts'

const of = (report: Report, id: NetworkId) => report.networks.find((item) => item.network === id)!

test('realistic AI has to be declared, with the right field for each network', async () => {
  const report = await check(await fixture('created.jpg'), { ai: 'created', realistic: true })
  assert.equal(of(report, 'instagram').declaration, 'required')
  assert.equal(of(report, 'instagram').label, 'likely')
  assert.deepEqual(of(report, 'instagram').field, {
    api: 'is_ai_generated',
    metricool: 'instagramData.isAiGenerated',
    value: true,
  })
  assert.equal(of(report, 'threads').field.api, 'is_made_with_ai')
  assert.equal(of(report, 'tiktok').field.api, 'is_aigc')
  assert.equal(of(report, 'linkedin').field.api, null)
  assert.equal(report.conflict, null)
  assert.match(report.summary, /Declare em: Instagram, Facebook, Threads e TikTok\./)
})

test('an edited photo shows on Meta only in the options', async () => {
  const report = await check(await fixture('edited.jpg'), { ai: 'edited', realistic: true })
  assert.equal(of(report, 'instagram').label, 'discreet')
  assert.equal(of(report, 'instagram').declaration, 'required')
})

test('a clear drawing does not have to be declared', async () => {
  const report = await check(await fixture('created.jpg'), { ai: 'created', realistic: false })
  assert.ok(report.networks.every(({ declaration }) => declaration === 'not-required'))
  assert.equal(of(report, 'instagram').label, 'likely', 'the automatic label can still come')
})

test('TikTok forbids declaring AI that was not used', async () => {
  for (const ai of ['none', 'minor'] as const) {
    const report = await check(await fixture('plain.jpg'), { ai })
    assert.equal(of(report, 'tiktok').declaration, 'do-not')
    assert.equal(of(report, 'instagram').declaration, 'not-required')
    assert.ok(report.networks.every(({ field }) => !field.value))
  }
})

test('an AI mark on a real photo gives the way to fix it at the source', async () => {
  const report = await check(await fixture('edited.jpg'), { ai: 'none' })
  assert.match(report.conflict!.text, /Adobe Firefly/)
  assert.ok(report.conflict!.steps.length >= 3)
  assert.equal(report.needsReview, true)
})

test('a small edit with an honest "edited" mark is not a conflict', async () => {
  const report = await check(await fixture('edited.jpg'), { ai: 'minor' })
  assert.equal(report.conflict, null)
})

test('saying "edited" about a file made by AI is a conflict', async () => {
  const report = await check(await fixture('created.jpg'), { ai: 'edited', realistic: true })
  assert.match(report.conflict!.text, /criou tudo/)
})

test('a prompt with the answer "no AI" goes to a person', async () => {
  const bytes = pngWith(await fixture('plain.png'), [['tEXt', Buffer.from('parameters\0gato')]])
  const report = await check(bytes, { ai: 'none' })
  assert.equal(report.needsReview, true)
  assert.equal(of(report, 'instagram').label, 'unknown')
})

test('without answers it asks instead of guessing', async () => {
  const report = await check(await fixture('plain.jpg'))
  assert.ok(report.networks.filter(({ applies }) => applies).every((n) => n.declaration === 'ask'))
  assert.equal(report.needsReview, true)
})

test('YouTube takes video, not images', async () => {
  const answers = { ai: 'created', realistic: true } as const
  assert.equal(of(await check(await fixture('plain.jpg'), answers), 'youtube').applies, false)
  const video = of(await check(await fixture('plain.mp4'), answers), 'youtube')
  assert.equal(video.applies, true)
  assert.equal(video.declaration, 'required')
})

test('a person made by AI uses the special field on Pinterest', async () => {
  const report = await check(await fixture('plain.jpg'), {
    ai: 'created',
    realistic: true,
    aiPerson: true,
  })
  assert.equal(of(report, 'pinterest').field.metricool, 'pinterestData.isAiGeneratedPerson')
})

test('old rules are marked, and every rule has a source and a date', async () => {
  const inspection = await inspect(await fixture('plain.jpg'))
  const later = advise(inspection, {}, { now: new Date('2027-12-01') })
  assert.ok(later.networks.every(({ stale }) => stale))
  const now = advise(inspection, {}, { now: new Date('2026-12-27') })
  assert.ok(now.networks.every(({ stale }) => !stale))
  for (const rule of RULES) {
    assert.match(rule.reviewedAt, /^\d{4}-\d{2}-\d{2}$/)
    assert.ok(
      rule.sources.every(({ url }) => url.startsWith('https://')),
      rule.id,
    )
  }
})

test('can answer for some networks only', async () => {
  const report = await check(await fixture('plain.jpg'), {}, { networks: ['x', 'tiktok'] })
  assert.deepEqual(
    report.networks.map(({ network }) => network),
    ['tiktok', 'x'],
  )
})
