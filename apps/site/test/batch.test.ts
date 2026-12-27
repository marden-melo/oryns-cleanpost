import assert from 'node:assert/strict'
import { test } from 'node:test'
import { advise, type Answers, type Inspection } from 'oryns-cleanpost'
import { batchState, isOpen } from '../src/batch.ts'

const inspection: Inspection = {
  format: 'jpeg',
  mimeType: 'image/jpeg',
  size: 1,
  level: 'none',
  signals: [],
  credential: { state: 'none', signer: null, generator: null, signedAt: null, problems: [] },
  privateData: [],
  notChecked: [],
}
const state = (answers: Answers) => batchState(advise(inspection, answers))

test('a file with half of the answers is still open', () => {
  assert.equal(state({}), 'falta responder')
  assert.equal(state({ ai: 'created' }), 'falta responder')
  assert.equal(isOpen(advise(inspection, { ai: 'edited' })), true)
})

test('says what to do when the answers are complete', () => {
  assert.equal(
    state({ ai: 'created', realistic: true }),
    'declare em Instagram, Facebook, Threads, TikTok',
  )
  assert.equal(state({ ai: 'created', realistic: false }), 'não precisa declarar')
  assert.equal(state({ ai: 'none' }), 'não precisa declarar')
})
