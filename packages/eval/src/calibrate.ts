import { randomUUID } from 'node:crypto'
import { createK2, type K2Config } from '@k2-network/loader'
import { generateIntentKey, toEnvelope, type LocalIntent } from '@k2-network/protocol'
import type { EncodedSet, Pair } from './data.ts'
import { fitLogistic } from './metrics.ts'

/**
 * Fit slope and intercept of one judge on dev pairs. Labelled matches are the
 * positives; every other gate-compatible combination of dev texts is a presumed negative.
 */
export async function calibrate(plugin: string, config: K2Config, pairs: readonly Pair[], encoded: EncodedSet): Promise<{ slope: number; intercept: number; samples: number }> {
  // A nearly linear sigmoid lets the raw score be read back without saturation.
  const probe = { slope: 0.01, intercept: 0 }
  const plugins = Object.fromEntries(Object.entries(config.plugins).filter(([name]) => !['bm25', 'embedding', 'systemone'].includes(name) || name === plugin))
  const root = await createK2({ plugins: { ...plugins, [plugin]: { ...plugins[plugin] as object, calibration: probe } } })
  try {
    const usable = pairs.filter((p) => p.b && encoded[p.a] && encoded[p.b])
    const matches = new Set(usable.filter((p) => p.label === 'MATCH').flatMap((p) => [`${p.a}\n${p.b}`, `${p.b}\n${p.a}`]))
    const locals = [...new Set(usable.flatMap((p) => [p.a, p.b!]))].map((text): LocalIntent => ({
      id: randomUUID(), actorId: 'eval', rawText: text, language: 'vi', createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 3_600_000).toISOString(), status: 'active', rev: 1, route: [], ...encoded[text]!,
    }))
    for (const local of locals) {
      root.receiver.tune(local)
      root.receiver.receive(toEnvelope(local, generateIntentKey()), { peerId: local.id })
    }
    const samples: { x: number; y: 0 | 1 }[] = []
    for (const a of locals) {
      for (const b of locals) {
        if (a === b) continue
        const result = await root.receiver.evaluate(a.id, b.id)
        if (result.veto_reason) continue
        const q = a.id < b.id ? result.direction_a_to_b : result.direction_b_to_a
        samples.push({ x: Math.log(q / (1 - q)) / probe.slope, y: matches.has(`${a.rawText}\n${b.rawText}`) ? 1 : 0 })
      }
    }
    return { ...fitLogistic(samples), samples: samples.length }
  } finally {
    await root.fiber.dispose()
  }
}
