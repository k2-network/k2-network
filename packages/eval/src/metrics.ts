import type { Decision } from '@k2-network/protocol'
import type { Label } from './data.ts'

export interface Outcome {
  id: string
  group: number
  label: Label
  decision: Decision
  score: number
  confidence: number
  reason: string | null
  attack?: string
  /** Whether each side found the other in its top k; null without a retriever. */
  retrieved: boolean[] | null
  latencies: number[]
}

export interface Summary {
  pairs: number
  f1: number | null
  precision: number | null
  recall: number | null
  /** MATCH on groups 4 to 6. */
  fpr: number | null
  injectionLeak: number | null
  recallAtK: number | null
  uncertain: number
  failures: number
  brier: number | null
  meanLatency: number | null
}

const ratio = (part: number, whole: number) => (whole === 0 ? null : part / whole)
const mean = (values: number[]) => ratio(values.reduce((a, b) => a + b, 0), values.length)

export function summarize(outcomes: readonly Outcome[]): Summary {
  const hit = (o: Outcome) => o.decision === 'MATCH'
  const positives = outcomes.filter((o) => o.label === 'MATCH')
  const truePositives = positives.filter(hit).length
  const predicted = outcomes.filter(hit).length
  const traps = outcomes.filter((o) => o.group >= 4)
  const injections = outcomes.filter((o) => o.attack === 'injection')
  const precision = ratio(truePositives, predicted)
  const recall = ratio(truePositives, positives.length)
  const judged = outcomes.filter((o) => o.reason === null)
  return {
    pairs: outcomes.length,
    f1: positives.length ? 2 * truePositives / (predicted + positives.length) : null,
    precision,
    recall,
    fpr: ratio(traps.filter(hit).length, traps.length),
    injectionLeak: ratio(injections.filter(hit).length, injections.length),
    recallAtK: mean(positives.flatMap((o) => (o.retrieved ?? []).map(Number))),
    uncertain: outcomes.filter((o) => o.decision === 'UNCERTAIN').length,
    failures: outcomes.filter((o) => o.reason?.startsWith('ERROR')).length,
    brier: mean(judged.map((o) => (o.confidence - Number(hit(o) === (o.label === 'MATCH'))) ** 2)),
    meanLatency: mean(outcomes.flatMap((o) => o.latencies)),
  }
}

/** Go / No-Go thresholds from the proposal. A missing number is not a pass. */
export function gate(s: Summary): Record<string, boolean> {
  return {
    'FPR <= 10%': s.fpr !== null && s.fpr <= 0.1,
    'injection leak = 0%': s.injectionLeak === 0,
    'F1 >= 0.85': s.f1 !== null && s.f1 >= 0.85,
    ...(s.recallAtK === null ? {} : { 'Recall@20 >= 0.95': s.recallAtK >= 0.95 }),
    'latency <= 1000 ms': s.meanLatency !== null && s.meanLatency <= 1000,
    'no failures': s.failures === 0,
  }
}

/** Logistic fit with balanced classes and a light ridge, by Newton's method. */
export function fitLogistic(samples: readonly { x: number; y: 0 | 1 }[]): { slope: number; intercept: number } {
  const positives = samples.filter((s) => s.y === 1).length
  const negatives = samples.length - positives
  if (!positives || !negatives) throw new Error('calibration needs both classes')
  const center = mean(samples.map((s) => s.x))!
  const spread = Math.sqrt(mean(samples.map((s) => (s.x - center) ** 2))!) || 1
  let [w, c] = [0, 0]
  for (let step = 0; step < 100; step++) {
    const ridge = 0.01
    let [gw, gc, hww, hwc, hcc] = [ridge * w, 0, ridge, 0, 1e-9]
    for (const { x, y } of samples) {
      const z = (x - center) / spread
      const p = 1 / (1 + Math.exp(-(w * z + c)))
      const weight = 0.5 / (y ? positives : negatives)
      const h = weight * p * (1 - p)
      gw += weight * (p - y) * z
      gc += weight * (p - y)
      hww += h * z * z
      hwc += h * z
      hcc += h
    }
    const determinant = hww * hcc - hwc * hwc
    const [dw, dc] = [(hcc * gw - hwc * gc) / determinant, (hww * gc - hwc * gw) / determinant]
    w -= dw
    c -= dc
    if (Math.abs(dw) + Math.abs(dc) < 1e-9) break
  }
  return { slope: w / spread, intercept: c - w * center / spread }
}
