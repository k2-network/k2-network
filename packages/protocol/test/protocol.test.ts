import assert from 'node:assert/strict'
import { test } from 'node:test'
import { certainty, checkEnvelope, fold, generateIntentKey, mutualDecision, toEnvelope, toMatchResult, words, type LocalIntent } from '../src/index.ts'

const intent = (over: Partial<LocalIntent> = {}): LocalIntent => ({
  id: 'a', actorId: 'actor-secret', rawText: 'Cần laptop dưới 20 triệu, gọi 0901234567', language: 'vi',
  createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 60_000).toISOString(), status: 'active', rev: 1, role: 'need',
  constraints: { price: { min: null, max: 20_000_000 }, geo: { code: 'VN-HCM-Q7', required: true }, time: null },
  publicText: 'Cần laptop', kw: ['laptop'], kwOpp: [], kwExclude: ['macbook'], statements: ['bí mật'], route: [], ...over,
})

test('folds Vietnamese text', () => {
  assert.equal(fold('Đổi Điện thoại'), 'doi dien thoai')
  assert.deepEqual(words('mong_nhe, M2'), ['mong', 'nhe', 'm2'])
})

test('the envelope of a need leaks no private field', () => {
  const envelope = toEnvelope(intent(), generateIntentKey())
  const wire = JSON.stringify(envelope)
  for (const secret of ['actor-secret', '0901234567', '20000000', 'Q7', 'macbook', 'bí mật']) assert.ok(!wire.includes(secret), secret)
  assert.equal(checkEnvelope(envelope), null)
})

test('two intents of one actor do not share a key', () => {
  assert.notEqual(generateIntentKey().publicKey, generateIntentKey().publicKey)
})

test('rejects tampered, expired and malformed envelopes', () => {
  const envelope = toEnvelope(intent({ role: 'offer' }), generateIntentKey())
  assert.equal(checkEnvelope({ ...envelope, public_text: 'Cần xe máy' }), 'INVALID_SIGNATURE')
  assert.equal(checkEnvelope({ ...envelope, core_attrs: { ...envelope.core_attrs, price: null } }), 'INVALID_SIGNATURE')
  assert.equal(checkEnvelope(envelope, Date.now() + 120_000), 'EXPIRED')
  assert.equal(checkEnvelope({ ...envelope, kw: Array(9).fill('x') }), 'INVALID_SHAPE')
  assert.equal(checkEnvelope(null as never), 'INVALID_SHAPE')
  assert.equal(checkEnvelope({ ...envelope, core_attrs: {} } as never), 'INVALID_SHAPE')
})

test('decision rules follow the problem statement', () => {
  const e = (ab: number, ba: number, confidence = 1, veto: string | null = null) => toMatchResult('a', 'b', { localToRemote: ab, remoteToLocal: ba, confidence, veto }).decision
  assert.equal(e(0.9, 0.9), 'MATCH')
  assert.equal(e(0.9, 0.9, 0.5), 'UNCERTAIN')
  assert.equal(e(0.5, 0.5), 'UNCERTAIN')
  assert.equal(e(1, 0), 'NO_MATCH')
  assert.equal(e(1, 1, 1, 'ROLE'), 'NO_MATCH')
  assert.throws(() => e(Number.NaN, 1), RangeError)
})

test('results are ordered by id and keep their directions', () => {
  const r = toMatchResult('z', 'b', { localToRemote: 0.9, remoteToLocal: 0.6, confidence: 1 })
  assert.deepEqual([r.intent_a_id, r.direction_a_to_b, r.direction_b_to_a], ['b', 0.6, 0.9])
})

test('certainty and mutual consent', () => {
  assert.equal(certainty(0.9, 0.2), 0.8)
  assert.equal(mutualDecision('MATCH', 'MATCH'), 'MATCH')
  assert.equal(mutualDecision('MATCH', 'UNCERTAIN'), 'UNCERTAIN')
  assert.equal(mutualDecision('MATCH', 'NO_MATCH'), 'NO_MATCH')
})
