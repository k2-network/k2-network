import { createPublicKey, generateKeyPairSync, sign, verify, type KeyObject } from 'node:crypto'
import { MAX_ENVELOPE_BYTES, MAX_KEYWORDS, MAX_TEXT, MIN_TEXT, type GossipEnvelope, type LocalIntent } from './types.ts'

export interface IntentKeyPair { publicKey: string; privateKey: KeyObject }

/** A fresh key per intent keeps two intents of one actor unlinkable. */
export function generateIntentKey(): IntentKeyPair {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  return { publicKey: `ed25519:${publicKey.export({ format: 'jwk' }).x}`, privateKey }
}

/** Deterministic JSON: object keys sorted, no whitespace. */
export function canonicalize(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(',')}]`
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1))
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalize(v)}`).join(',')}}`
  }
  return JSON.stringify(value)
}

function payload(envelope: GossipEnvelope): Buffer {
  const { sig: _, ...rest } = envelope
  return Buffer.from(canonicalize(rest))
}

export function signEnvelope(unsigned: Omit<GossipEnvelope, 'sig' | 'intent_key'>, key: IntentKeyPair): GossipEnvelope {
  const envelope: GossipEnvelope = { ...unsigned, intent_key: key.publicKey, sig: '' }
  envelope.sig = sign(null, payload(envelope), key.privateKey).toString('base64url')
  return envelope
}

/** Project a local intent onto Ring 1. The budget of a need and the sub-city location stay local. */
export function toEnvelope(intent: LocalIntent, key: IntentKeyPair): GossipEnvelope {
  const { price, geo, time } = intent.constraints
  const envelope = signEnvelope({
    ver: 1,
    schema_ver: 1,
    id: intent.id,
    created_at: intent.createdAt,
    expires_at: intent.expiresAt,
    rev: intent.rev,
    role: intent.role,
    lang: intent.language,
    core_attrs: {
      price: intent.role === 'offer' ? price : null,
      geo: geo && { code: geo.code.split('-').slice(0, 2).join('-'), required: geo.required },
      time,
    },
    public_text: intent.publicText,
    kw: intent.kw.slice(0, MAX_KEYWORDS),
    kw_opp: intent.kwOpp.slice(0, MAX_KEYWORDS),
    route: intent.route,
  }, key)
  const problem = checkEnvelope(envelope)
  if (problem) throw new Error(`cannot publish intent ${intent.id}: ${problem}`)
  return envelope
}

const ROLES = new Set(['offer', 'need', 'exchange', 'resonance'])
const isStrings = (v: unknown, max: number) => Array.isArray(v) && v.length <= max && v.every((x) => typeof x === 'string' && x.length <= 100)
const isBound = (v: unknown) => v === null || Number.isSafeInteger(v)

function wellFormed(e: GossipEnvelope): boolean {
  const c = e.core_attrs
  if (e.ver !== 1 || e.schema_ver !== 1 || !ROLES.has(e.role) || !c || typeof c !== 'object') return false
  if (![e.id, e.intent_key, e.sig, e.lang].every((x) => typeof x === 'string' && x.length > 0)) return false
  if (!Number.isSafeInteger(e.rev) || e.rev < 1) return false
  if (Number.isNaN(Date.parse(e.created_at)) || Number.isNaN(Date.parse(e.expires_at))) return false
  if (typeof e.public_text !== 'string') return false
  const length = e.public_text.trim().length
  if (length < MIN_TEXT || length > MAX_TEXT) return false
  if (!isStrings(e.kw, MAX_KEYWORDS) || !isStrings(e.kw_opp, MAX_KEYWORDS) || !isStrings(e.route, MAX_KEYWORDS)) return false
  if (c.price !== null && !(isBound(c.price?.min) && isBound(c.price?.max))) return false
  if (c.geo !== null && !(typeof c.geo?.code === 'string' && typeof c.geo.required === 'boolean')) return false
  return c.time === null || (isStrings(c.time?.days, 7) && isStrings(c.time?.parts, 4))
}

/** Structure, size, expiry and signature. Returns the reason for rejection, or null. */
export function checkEnvelope(envelope: GossipEnvelope, now: number = Date.now()): string | null {
  try {
    if (!envelope || !wellFormed(envelope)) return 'INVALID_SHAPE'
    if (Buffer.byteLength(canonicalize(envelope)) > MAX_ENVELOPE_BYTES) return 'TOO_LARGE'
    if (now > Date.parse(envelope.expires_at)) return 'EXPIRED'
    const [algorithm, x] = envelope.intent_key.split(':')
    if (algorithm !== 'ed25519' || !x) return 'INVALID_SIGNATURE'
    const key = createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x }, format: 'jwk' })
    return verify(null, payload(envelope), key, Buffer.from(envelope.sig, 'base64url')) ? null : 'INVALID_SIGNATURE'
  } catch {
    return 'INVALID_SHAPE'
  }
}
