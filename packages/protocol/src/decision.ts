import { DEFAULT_THRESHOLDS, type Decision, type MatchResult, type Thresholds } from './types.ts'

/** What a judge concludes about one pair, seen from the local intent. */
export interface Evidence {
  /** How well the remote intent satisfies the local one, in [0, 1]. */
  localToRemote: number
  /** How well the local intent satisfies the remote one, in [0, 1]. */
  remoteToLocal: number
  /** Certainty about "satisfies or not", in [0, 1]. */
  confidence: number
  veto?: string | null
}

const unit = (x: number) => {
  if (!Number.isFinite(x)) throw new RangeError(`expected a finite number, got ${x}`)
  return Math.min(1, Math.max(0, x))
}

/** Certainty for two "is satisfied" probabilities: the weaker direction decides. */
export function certainty(qAB: number, qBA: number): number {
  return Math.min(Math.max(qAB, 1 - qAB), Math.max(qBA, 1 - qBA))
}

export function toMatchResult(localId: string, remoteId: string, evidence: Evidence, thresholds: Thresholds = DEFAULT_THRESHOLDS): MatchResult {
  const veto = evidence.veto ?? null
  const ab = unit(evidence.localToRemote)
  const ba = unit(evidence.remoteToLocal)
  const confidence = unit(evidence.confidence)
  const score = veto === null ? Math.sqrt(ab * ba) : 0
  let decision: Decision = 'NO_MATCH'
  if (veto === null && score >= thresholds.match && confidence >= thresholds.confidence) decision = 'MATCH'
  else if (veto === null && score >= thresholds.low) decision = 'UNCERTAIN'
  const ordered = localId < remoteId
  return {
    intent_a_id: ordered ? localId : remoteId,
    intent_b_id: ordered ? remoteId : localId,
    decision,
    score,
    direction_a_to_b: ordered ? ab : ba,
    direction_b_to_a: ordered ? ba : ab,
    confidence,
    veto_reason: veto,
  }
}

/** A pair matches only when the agents on both sides say MATCH. */
export function mutualDecision(a: Decision, b: Decision): Decision {
  if (a === 'NO_MATCH' || b === 'NO_MATCH') return 'NO_MATCH'
  return a === 'MATCH' && b === 'MATCH' ? 'MATCH' : 'UNCERTAIN'
}
