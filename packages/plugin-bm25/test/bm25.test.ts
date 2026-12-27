import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Context } from 'cordis'
import { Receiver, Transmitter } from '@k2-network/core'
import { generateIntentKey, toEnvelope, type LocalIntent } from '@k2-network/protocol'
import * as bm25 from '../src/index.ts'

const intent = (id: string, over: Partial<LocalIntent>): LocalIntent => ({
  id, actorId: 'x', rawText: 'x', language: 'vi', createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 60_000).toISOString(),
  status: 'active', rev: 1, role: 'offer', constraints: { price: null, geo: null, time: null }, publicText: 'text', kw: [], kwOpp: [], kwExclude: [], statements: [], route: [], ...over,
})
async function setup(local: Partial<LocalIntent>, remotes: Record<string, Partial<LocalIntent>>) {
  const root = new Context()
  await root.use(Transmitter)
  await root.use(Receiver)
  await root.use(bm25)
  root.receiver.tune(intent('me', { role: 'need', ...local }))
  for (const [id, over] of Object.entries(remotes)) assert.ok(root.receiver.receive(toEnvelope(intent(id, over), generateIntentKey()), { peerId: 'p' }).accepted)
  return root
}

test('finds the counterpart through opposite keywords and ignores diacritics', async () => {
  const root = await setup({ publicText: 'Cần đồ để viết code', kwOpp: ['laptop'] }, { hit: { publicText: 'Bán Laptop cũ', kw: ['laptop'] }, miss: { publicText: 'Bán ghế gỗ', kw: ['ghe_go'] } })
  assert.deepEqual((await root.receiver.candidates('me')).map((e) => e.id), ['hit'])
})
test('a rejected keyword vetoes only when all its words occur', async () => {
  const root = await setup({ kw: ['laptop'], kwExclude: ['hut_thuoc'] }, { yes: { publicText: 'laptop, có hút thuốc' }, no: { publicText: 'laptop và thuốc' } })
  assert.equal((await root.receiver.evaluate('me', 'yes')).veto_reason, 'REJECT_EXCLUDED_KEYWORD')
  assert.equal((await root.receiver.evaluate('me', 'no')).veto_reason, null)
})
