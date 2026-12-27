export type Role = 'offer' | 'need' | 'exchange' | 'resonance'
export type IntentStatus = 'active' | 'matched' | 'expired' | 'cancelled'
export type Decision = 'MATCH' | 'UNCERTAIN' | 'NO_MATCH'

/** Range in VND. For an offer, `min` is the lowest accepted price; for a need, `max` is the budget. */
export interface PriceRange { min: number | null; max: number | null }
export interface GeoConstraint { code: string; required: boolean }
export interface TimeConstraint { days: string[]; parts: string[] }

export interface HardConstraints {
  price: PriceRange | null
  geo: GeoConstraint | null
  time: TimeConstraint | null
}

/** The full intent. It stays on the machine of the actor who wrote it. */
export interface LocalIntent {
  id: string
  actorId: string
  rawText: string
  language: string
  createdAt: string
  expiresAt: string
  status: IntentStatus
  rev: number
  role: Role
  constraints: HardConstraints
  /** `rawText` without personal data or the budget of a need. */
  publicText: string
  kw: string[]
  kwOpp: string[]
  /** Keywords the actor rejects. Never published. */
  kwExclude: string[]
  /** Conditions the other side must satisfy. Never published. */
  statements: string[]
  route: string[]
}

/** What an actor hands to the transmitter. */
export interface IntentDraft {
  actorId: string
  rawText: string
  language?: string
  expiresAt?: string
}

/** Ring 1: the public packet on the gossip network. */
export interface GossipEnvelope {
  ver: 1
  schema_ver: 1
  id: string
  intent_key: string
  sig: string
  created_at: string
  expires_at: string
  rev: number
  role: Role
  lang: string
  core_attrs: HardConstraints
  public_text: string
  kw: string[]
  kw_opp: string[]
  route: string[]
}

export interface MatchResult {
  intent_a_id: string
  intent_b_id: string
  decision: Decision
  score: number
  direction_a_to_b: number
  direction_b_to_a: number
  confidence: number
  veto_reason: string | null
}

export interface Thresholds { match: number; low: number; confidence: number }
export const DEFAULT_THRESHOLDS: Readonly<Thresholds> = { match: 0.7, low: 0.4, confidence: 0.75 }
export const MAX_KEYWORDS = 8
export const MIN_TEXT = 3
export const MAX_TEXT = 2000
export const MAX_ENVELOPE_BYTES = 4096
