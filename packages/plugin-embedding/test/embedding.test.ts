import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Context } from 'cordis'
import { Embedder, Receiver, Transmitter } from '@k2-network/core'
import { generateIntentKey, toEnvelope, type LocalIntent } from '@k2-network/protocol'
import * as embedding from '../src/index.ts'

const intent = (id: string, role: 'need' | 'offer', publicText: string): LocalIntent => ({
  id, actorId: 'x', rawText: publicText, language: 'vi', createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 60_000).toISOString(),
  status: 'active', rev: 1, role, constraints: { price: null, geo: null, time: null }, publicText, kw: [], kwOpp: [], kwExclude: [], statements: [], route: [],
})

test('concurrent work shares requests, and a failed batch is not cached', async () => {
  let calls = 0, broken = true
  const root = new Context()
  await root.use(Transmitter)
  await root.use(Receiver)
  await root.use(class extends Embedder {
    model = 'fake'
    async embed(texts: string[]) {
      calls++
      if (broken) throw new Error('down')
      return texts.map((t) => (t.includes('mèo') ? [1, 0] : [0, 1]))
    }
  })
  await root.use(embedding)
  root.receiver.tune(intent('me', 'need', 'cần nuôi mèo'))
  for (const [id, text] of [['cat', 'tặng mèo con'], ['car', 'bán ô tô']] as const) root.receiver.receive(toEnvelope(intent(id, 'offer', text), generateIntentKey()), { peerId: 'p' })
  await assert.rejects(root.receiver.candidates('me'), /down/)
  ;[calls, broken] = [0, false]
  const rankings = await Promise.all(Array.from({ length: 5 }, () => root.receiver.candidates('me')))
  assert.equal(calls, 1)
  for (const ranking of rankings) assert.equal(ranking[0]!.id, 'cat')
})
