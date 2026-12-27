import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Context } from 'cordis'
import { generateIntentKey, toEnvelope, type LocalIntent } from '@k2-network/protocol'
import { K2Error, Receiver, Transmitter, type Judge, type ReceiverConfig } from '../src/index.ts'

let n = 0
const intent = (over: Partial<LocalIntent> = {}): LocalIntent => ({
  id: `i${++n}`, actorId: 'x', rawText: 'text', language: 'vi', createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 60_000).toISOString(),
  status: 'active', rev: 1, role: 'need', constraints: { price: null, geo: null, time: null }, publicText: 'cần laptop', kw: [], kwOpp: [], kwExclude: [], statements: [], route: [], ...over,
})
const sure: Judge = { name: 'sure', judge: () => ({ localToRemote: 1, remoteToLocal: 1, confidence: 1 }) }

async function setup(config: ReceiverConfig = {}) {
  const root = new Context()
  await root.use(Transmitter)
  await root.use(Receiver, config)
  const local = intent()
  root.receiver.tune(local)
  const send = (over: Partial<LocalIntent> = {}, key = generateIntentKey()) => {
    const envelope = toEnvelope(intent({ role: 'offer', ...over }), key)
    return { envelope, outcome: root.receiver.receive(envelope, { peerId: 'p' }) }
  }
  return { root, local, send }
}
const code = (expected: string) => (error: unknown) => error instanceof K2Error && error.code === expected

test('unloading a plugin removes everything it registered', async () => {
  const { root } = await setup()
  const fiber = root.use({ name: 'mine', inject: ['receiver'], apply(ctx: Context) {
    ctx.receiver.judge(sure)
    ctx.receiver.pairGate({ name: 'g', check: () => null })
  } })
  await fiber
  assert.deepEqual([root.receiver.describe().judges, root.receiver.describe().pairGates], [['sure'], ['g']])
  await fiber.dispose()
  assert.deepEqual([root.receiver.describe().judges, root.receiver.describe().pairGates], [[], []])
})

test('duplicate names and second policies are refused', async () => {
  const { root } = await setup()
  root.receiver.judge(sure)
  assert.throws(() => root.receiver.judge(sure), code('DUPLICATE_PLUGIN'))
  root.receiver.policy({ name: 'p', combine: (e) => e[0]! })
  assert.throws(() => root.receiver.policy({ name: 'q', combine: (e) => e[0]! }), code('DUPLICATE_PLUGIN'))
})

test('receive rejects own, replayed, hijacked and forged packets', async () => {
  const { root, send, local } = await setup()
  const key = generateIntentKey()
  const { envelope, outcome } = send({ id: 'r' }, key)
  assert.deepEqual(outcome, { accepted: true })
  assert.deepEqual(root.receiver.receive(envelope, { peerId: 'p' }), { accepted: false, reason: 'DUPLICATE' })
  assert.deepEqual(send({ id: 'r', rev: 2 }).outcome, { accepted: false, reason: 'KEY_MISMATCH' })
  assert.deepEqual(send({ id: 'r', rev: 2 }, key).outcome, { accepted: true })
  assert.deepEqual(root.receiver.receive({ ...envelope, id: 'other' }, { peerId: 'p' }), { accepted: false, reason: 'INVALID_SIGNATURE' })
  assert.deepEqual(root.receiver.receive(root.transmitter.publish(local), { peerId: 'p' }), { accepted: false, reason: 'SELF' })
})

test('no policy or judge can undo a veto', async () => {
  const { root, local, send } = await setup()
  const { envelope } = send()
  root.receiver.judge(sure)
  root.receiver.judge({ name: 'no', judge: () => ({ localToRemote: 1, remoteToLocal: 1, confidence: 1, veto: 'BAD' }) })
  root.receiver.policy({ name: 'yes', combine: () => ({ localToRemote: 1, remoteToLocal: 1, confidence: 1 }) })
  const result = await root.receiver.evaluate(local.id, envelope.id)
  assert.deepEqual([result.decision, result.veto_reason], ['NO_MATCH', 'BAD'])
})

test('missing, slow, broken and nonsense judges fail closed', async () => {
  const { root, local, send } = await setup({ judgeTimeout: 20 })
  const { envelope } = send()
  const evaluate = () => root.receiver.evaluate(local.id, envelope.id)
  await assert.rejects(evaluate(), code('NO_JUDGE'))
  const with_ = async (judge: Judge['judge'], check: (e: unknown) => boolean) => {
    const off = root.receiver.judge({ name: 'j', judge })
    await assert.rejects(evaluate(), check)
    off()
  }
  await with_(() => new Promise(() => {}), code('MATCH_TIMEOUT'))
  await with_(() => { throw new Error('boom') }, code('JUDGE_FAILED'))
  await with_(() => ({ localToRemote: Number.NaN, remoteToLocal: 1, confidence: 1 }), code('JUDGE_FAILED'))
})

test('rankings are fused, gated and capped at k', async () => {
  const { root, local, send } = await setup({ k: 2 })
  for (const id of ['a', 'b', 'c', 'd']) send({ id })
  root.receiver.pairGate({ name: 'no-a', check: (_, r) => (r.id === 'a' ? 'A' : null) })
  root.receiver.retriever({ name: 'r1', rank: () => ['a', 'b', 'c', 'd'] })
  root.receiver.retriever({ name: 'r2', rank: () => ['d', 'b'] })
  assert.deepEqual((await root.receiver.candidates(local.id)).map((e) => e.id), ['b', 'd'])
  root.receiver.judge(sure)
  const report = await root.receiver.scan(local.id)
  assert.deepEqual([report.results.length, report.failures.length], [2, 0])
})

test('compose rejects bad input and texts nobody understands', async () => {
  const { root } = await setup()
  await assert.rejects(root.transmitter.compose({ actorId: 'x', rawText: ' a ' }), code('INVALID_INPUT'))
  await assert.rejects(root.transmitter.compose({ actorId: 'x', rawText: 'xin chào' }), code('NON_INTENT'))
})

test('the inbox is bounded', async () => {
  const { root, local, send } = await setup({ inboxSize: 3 })
  for (let i = 0; i < 10; i++) send()
  assert.equal((await root.receiver.candidates(local.id)).length, 3)
})
