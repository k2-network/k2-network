import type { Context } from 'cordis'
import type {} from '@k2-network/core'
import { certainty, type GossipEnvelope, type LocalIntent } from '@k2-network/protocol'

export const name = 'embedding'
export const inject = ['receiver', 'embedder']

export interface Config {
  retrieve?: boolean
  judge?: boolean
  cacheSize?: number
  /** q = sigmoid(slope * cosine + intercept), fitted on the dev split per model. */
  calibration?: { slope: number; intercept: number }
}

const spaced = (keywords: string[]) => keywords.join(', ').replaceAll('_', ' ')
/** What a side looks for, and what a side presents. */
const localTexts = (i: LocalIntent) => ({ wants: `${i.publicText}. ${spaced(i.kwOpp)}`, shows: `${i.publicText}. ${spaced(i.kw)}` })
const remoteTexts = (e: GossipEnvelope) => ({ wants: `${e.public_text}. ${spaced(e.kw_opp)}`, shows: `${e.public_text}. ${spaced(e.kw)}` })

export function cosine(a: readonly number[], b: readonly number[]): number {
  if (a.length !== b.length || a.length === 0) throw new Error(`vector sizes differ: ${a.length} and ${b.length}`)
  let dot = 0, aa = 0, bb = 0
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!
    aa += a[i]! ** 2
    bb += b[i]! ** 2
  }
  return aa && bb ? dot / Math.sqrt(aa * bb) : 0
}

export function apply(ctx: Context, config: Config = {}): void {
  const { retrieve = true, judge = true, cacheSize = 25_000, calibration = { slope: 20, intercept: -12 } } = config ?? {}
  // Promises are cached, so pairs evaluated at the same time share one request per text.
  const cache = new Map<string, Promise<number[]>>()

  async function vectors(texts: string[]): Promise<(text: string) => number[]> {
    const wanted = [...new Set(texts)]
    const missing = wanted.filter((text) => !cache.has(text))
    if (missing.length) {
      // No caller's signal here: others may be waiting for the same batch.
      const batch = ctx.embedder.embed(missing).then((fresh) => {
        if (fresh.length !== missing.length) throw new Error(`embedder returned ${fresh.length} vectors for ${missing.length} texts`)
        return fresh
      })
      missing.forEach((text, i) => {
        const vector = batch.then((fresh) => fresh[i]!)
        cache.set(text, vector)
        vector.catch(() => cache.delete(text))
      })
    }
    const pending = wanted.map((text) => cache.get(text)!)
    while (cache.size > cacheSize) cache.delete(cache.keys().next().value!)
    const found = new Map((await Promise.all(pending)).map((vector, i) => [wanted[i]!, vector]))
    return (text) => found.get(text)!
  }

  if (retrieve) {
    ctx.receiver.retriever({
      name,
      async rank(local, remotes) {
        const mine = localTexts(local)
        const theirs = remotes.map(remoteTexts)
        const of = await vectors([mine.wants, mine.shows, ...theirs.flatMap((t) => [t.wants, t.shows])])
        return remotes
          .map((remote, i) => ({ id: remote.id, score: cosine(of(mine.wants), of(theirs[i]!.shows)) + cosine(of(theirs[i]!.wants), of(mine.shows)) }))
          .sort((a, b) => b.score - a.score)
          .map((hit) => hit.id)
      },
    })
  }
  if (judge) {
    ctx.receiver.judge({
      name,
      async judge(local, remote) {
        const [mine, theirs] = [localTexts(local), remoteTexts(remote)]
        const of = await vectors([mine.wants, mine.shows, theirs.wants, theirs.shows])
        const q = (score: number) => 1 / (1 + Math.exp(-(calibration.slope * score + calibration.intercept)))
        const localToRemote = q(cosine(of(mine.wants), of(theirs.shows)))
        const remoteToLocal = q(cosine(of(theirs.wants), of(mine.shows)))
        return { localToRemote, remoteToLocal, confidence: certainty(localToRemote, remoteToLocal) }
      },
    })
  }
}
