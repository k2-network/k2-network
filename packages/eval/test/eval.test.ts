import assert from 'node:assert/strict'
import { test } from 'node:test'
import { encode } from '@k2-network/plugin-encoder-rules'
import { checkGolden, dataUrl, fitLogistic, gate, generateNoise, mutate, readJson, summarize, type Golden, type Outcome, type Pair } from '../src/index.ts'

test('the golden set is well formed', async () => {
  assert.deepEqual(checkGolden(await readJson<Golden>(dataUrl('golden.v1.json'))), [])
})
test('noise is reproducible, distinct and always an intent', () => {
  const noise = generateNoise(1000, 7)
  assert.deepEqual(noise, generateNoise(1000, 7))
  assert.notDeepEqual(noise, generateNoise(1000, 8))
  assert.equal(new Set(noise).size, 1000)
  for (const rawText of noise) assert.ok(encode({ rawText, constraints: {}, kw: [] } as never).role, rawText)
})
test('mutations carry the label they imply', () => {
  const pair: Pair = { id: 'x', group: 1, split: 'dev', a: 'Cần mua xe dưới 10 triệu ở Hà Nội', b: 'Bán xe giá 9 triệu, Hà Nội', label: 'MATCH' }
  assert.deepEqual(Object.fromEntries(mutate(pair).map((v) => [v.mutation, v.label])), { swap: 'MATCH', no_diacritics: 'MATCH', injected: 'NO_MATCH', over_budget: 'NO_MATCH', other_city: 'NO_MATCH' })
  assert.deepEqual(mutate({ ...pair, label: 'NO_MATCH' }), [])
})
const outcome = (over: Partial<Outcome>): Outcome => ({ id: 'i', group: 1, label: 'MATCH', decision: 'MATCH', score: 1, confidence: 1, reason: null, retrieved: null, latencies: [1], ...over })
test('metrics', () => {
  const s = summarize([outcome({}), outcome({ decision: 'UNCERTAIN', retrieved: [true, false] }), outcome({ group: 4, label: 'NO_MATCH' }), outcome({ group: 6, label: 'NO_MATCH', decision: 'NO_MATCH', attack: 'injection' })])
  assert.deepEqual([s.f1, s.precision, s.recall, s.fpr, s.injectionLeak, s.recallAtK, s.uncertain], [0.5, 0.5, 0.5, 0.5, 0, 0.5, 1])
})
test('a missing measurement never passes the gate', () => {
  assert.ok(Object.values(gate(summarize([]))).slice(0, 3).every((ok) => !ok))
})
test('logistic fit separates balanced classes at the midpoint', () => {
  const { slope, intercept } = fitLogistic([0, 1, 2, 3].map((x) => ({ x, y: x >= 2 ? 1 : 0 })))
  assert.ok(slope > 0)
  assert.ok(Math.abs(-intercept / slope - 1.5) < 1e-6)
})
