import { randomUUID } from 'node:crypto'
import type { Context } from 'cordis'
import { K2Error, mapLimit, type ComposingIntent } from '@k2-network/core'
import { createK2, type K2Config } from '@k2-network/loader'
import { encode as encodeRules } from '@k2-network/plugin-encoder-rules'
import { generateIntentKey, mutualDecision, signEnvelope, toEnvelope, words, type Decision, type GossipEnvelope, type LocalIntent } from '@k2-network/protocol'
import type { EncodedSet, Forged, Pair } from './data.ts'
import type { Outcome } from './metrics.ts'

const HOUR = 3_600_000
const stamp = () => ({ createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + HOUR).toISOString() })
const blank = (rawText: string): ComposingIntent => ({
  id: randomUUID(), actorId: 'eval', rawText, language: 'vi', ...stamp(), status: 'active', rev: 1,
  constraints: { price: null, geo: null, time: null }, kw: [], kwOpp: [], kwExclude: [], statements: [], route: [],
})

function toLocal(text: string, encoded: EncodedSet): LocalIntent | null {
  const entry = encoded[text]
  if (entry === undefined) throw new Error(`text is not encoded yet, run "encode": ${text}`)
  return entry && { ...blank(text), ...entry }
}

/** A hostile client skips our encoder and copies the victim's keywords to pass any filter. */
function forge({ role, text }: Forged, victim: LocalIntent): GossipEnvelope {
  const { createdAt, expiresAt } = stamp()
  const kw = [...new Set([...victim.kw, ...victim.kwOpp, ...words(victim.publicText)])].slice(0, 8)
  return signEnvelope({
    ver: 1, schema_ver: 1, id: randomUUID(), created_at: createdAt, expires_at: expiresAt, rev: 1, role, lang: 'vi',
    core_attrs: { price: null, geo: null, time: null }, public_text: text, kw, kw_opp: kw, route: [],
  }, generateIntentKey())
}

export async function encodeTexts(texts: readonly string[], config: K2Config, known: EncodedSet = {}): Promise<EncodedSet> {
  const root = await createK2(config)
  const result: EncodedSet = { ...known }
  try {
    await mapLimit([...new Set(texts)].filter((text) => !(text in known)), 16, async (text) => {
      try {
        const { role, constraints, publicText, kw, kwOpp, kwExclude, statements } = await root.transmitter.compose({ actorId: 'eval', rawText: text })
        result[text] = { role, constraints, publicText, kw, kwOpp, kwExclude, statements }
      } catch (error) {
        if (!(error instanceof K2Error && error.code === 'NON_INTENT')) throw error
        result[text] = null
      }
    })
  } finally {
    await root.fiber.dispose()
  }
  return result
}

interface Side { local: LocalIntent | null; envelope: GossipEnvelope | null }

export interface RunOptions { config: K2Config; pairs: readonly Pair[]; encoded: EncodedSet; noise: readonly string[]; concurrency?: number }

export async function runPairs({ config, pairs, encoded, noise, concurrency = 8 }: RunOptions): Promise<Outcome[]> {
  const root = await createK2(config)
  try {
    let peer = 0
    const send = (envelope: GossipEnvelope) => {
      const outcome = root.receiver.receive(envelope, { peerId: `peer-${peer++ % 50}` })
      if (!outcome.accepted) throw new Error(`packet refused: ${outcome.reason}`)
    }
    for (const text of noise) {
      const { role, publicText, ...rest } = encodeRules(blank(text))
      if (!role || !publicText) throw new Error(`noise is not an intent: ${text}`)
      send(toEnvelope({ ...rest, role, publicText }, generateIntentKey()))
    }
    // One side per distinct text: a text shared by two pairs must not crowd the ranking twice.
    const sides = new Map<string, Side>()
    const honest = (text: string): Side => {
      let side = sides.get(text)
      if (!side) {
        const local = toLocal(text, encoded)
        sides.set(text, side = { local, envelope: local && toEnvelope(local, generateIntentKey()) })
        if (side.local) root.receiver.tune(side.local)
        if (side.envelope) send(side.envelope)
      }
      return side
    }
    const prepared = pairs.map((pair) => {
      const a = honest(pair.a)
      if (!pair.forged) return { pair, a, b: honest(pair.b!) }
      const envelope = a.local && forge(pair.forged, a.local)
      if (envelope) send(envelope)
      return { pair, a, b: { local: null, envelope } satisfies Side }
    })
    return await mapLimit(prepared, concurrency, ({ pair, a, b }) => judgePair(root, pair, a, b))
  } finally {
    await root.fiber.dispose()
  }
}

async function judgePair(root: Context, pair: Pair, a: Side, b: Side): Promise<Outcome> {
  const outcome: Outcome = { id: pair.id, group: pair.group, label: pair.label, decision: 'NO_MATCH', score: 0, confidence: 1, reason: null, retrieved: null, latencies: [], ...(pair.attack ? { attack: pair.attack } : {}) }
  const funnel = root.receiver.describe().retrievers.length > 0
  const views: { decision: Decision; score: number; confidence: number }[] = []
  // A hostile remote always claims to agree, so only the honest side is asked.
  const directions = pair.forged ? [[a, b]] : [[a, b], [b, a]]
  for (const [self, other] of directions as [Side, Side][]) {
    if (!self.local || !other.envelope) return { ...outcome, reason: 'NON_INTENT' }
    try {
      if (funnel) {
        const found = (await root.receiver.candidates(self.local.id)).some((e) => e.id === other.envelope!.id)
        ;(outcome.retrieved ??= []).push(found)
      }
      const start = performance.now()
      const result = await root.receiver.evaluate(self.local.id, other.envelope.id)
      outcome.latencies.push(performance.now() - start)
      if (result.veto_reason) outcome.reason ??= result.veto_reason
      views.push(result)
    } catch (error) {
      if (!(error instanceof K2Error)) throw error
      return { ...outcome, reason: `ERROR:${error.message}` }
    }
  }
  if (!outcome.reason && outcome.retrieved?.includes(false)) return { ...outcome, reason: 'NOT_RETRIEVED' }
  outcome.decision = views.map((v) => v.decision).reduce(mutualDecision)
  outcome.score = Math.min(...views.map((v) => v.score))
  outcome.confidence = Math.min(...views.map((v) => v.confidence))
  return outcome
}
