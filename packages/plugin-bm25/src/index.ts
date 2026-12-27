import type { Context } from 'cordis'
import type {} from '@k2-network/core'
import { certainty, words, type GossipEnvelope, type LocalIntent } from '@k2-network/protocol'

export const name = 'bm25'
export const inject = ['receiver']

export interface Config {
  retrieve?: boolean
  judge?: boolean
  k1?: number
  b?: number
  /** q = sigmoid(slope * score + intercept), fitted on the dev split. */
  calibration?: { slope: number; intercept: number }
}

interface Side { text: string; kw: string[]; kwOpp: string[] }
const localSide = (i: LocalIntent): Side => ({ text: i.publicText, kw: i.kw, kwOpp: i.kwOpp })
const remoteSide = (e: GossipEnvelope): Side => ({ text: e.public_text, kw: e.kw, kwOpp: e.kw_opp })

/** Words that state a role, not a topic. */
const STOP = new Set('can mua ban tim kiem muon thue cho nhan toi minh em anh la co va de voi mot nguoi gia o tai khong duoc cua trieu tr cu'.split(' '))

function terms(text: string): string[] {
  const tokens = words(text)
  const single = tokens.filter((token) => !STOP.has(token))
  // Vietnamese words are mostly two syllables, so bigrams carry the meaning.
  const pairs = tokens.slice(1).map((token, i) => `${tokens[i]}_${token}`).filter((pair) => !pair.split('_').some((part) => STOP.has(part)))
  return [...single, ...pairs]
}

interface Doc { counts: Map<string, number>; length: number }
function toDoc(side: Side): Doc {
  const all = [side.text, ...side.kw].flatMap(terms)
  const counts = new Map<string, number>()
  for (const term of all) counts.set(term, (counts.get(term) ?? 0) + 1)
  return { counts, length: all.length }
}
const toQuery = (side: Side) => new Set([...side.kw, ...side.kwOpp].flatMap(terms))

export class Index {
  readonly k1: number
  readonly b: number
  private readonly docs = new WeakMap<GossipEnvelope, Doc>()
  private readonly queries = new WeakMap<GossipEnvelope, Set<string>>()
  private stats: { key: readonly GossipEnvelope[]; df: Map<string, number>; n: number; average: number } | undefined

  constructor(k1: number, b: number) {
    this.k1 = k1
    this.b = b
  }

  doc(envelope: GossipEnvelope): Doc {
    let doc = this.docs.get(envelope)
    if (!doc) this.docs.set(envelope, doc = toDoc(remoteSide(envelope)))
    return doc
  }

  query(envelope: GossipEnvelope): Set<string> {
    let query = this.queries.get(envelope)
    if (!query) this.queries.set(envelope, query = toQuery(remoteSide(envelope)))
    return query
  }

  load(corpus: readonly GossipEnvelope[]): void {
    const known = this.stats?.key
    if (known && known.length === corpus.length && known.every((envelope, i) => envelope === corpus[i])) return
    const df = new Map<string, number>()
    let total = 0
    for (const envelope of corpus) {
      const doc = this.doc(envelope)
      total += doc.length
      for (const term of doc.counts.keys()) df.set(term, (df.get(term) ?? 0) + 1)
    }
    this.stats = { key: corpus, df, n: corpus.length, average: total / corpus.length || 1 }
  }

  private idf(term: string): number {
    const { df, n } = this.stats!
    const hits = df.get(term) ?? 0
    return Math.log(1 + (n - hits + 0.5) / (hits + 0.5))
  }

  score(query: Set<string>, doc: Doc): number {
    let sum = 0
    for (const term of query) {
      const tf = doc.counts.get(term)
      if (tf) sum += this.idf(term) * tf * (this.k1 + 1) / (tf + this.k1 * (1 - this.b + this.b * doc.length / this.stats!.average))
    }
    return sum
  }
}

const sigmoid = (x: number) => 1 / (1 + Math.exp(-x))

/** Rejected keywords match only when all their words occur in the remote text. */
export function excluded(local: LocalIntent, remote: GossipEnvelope): boolean {
  const present = new Set([remote.public_text, ...remote.kw].flatMap(words))
  return local.kwExclude.some((item) => {
    const parts = words(item)
    return parts.length > 0 && parts.every((part) => present.has(part))
  })
}

export function apply(ctx: Context, config: Config = {}): void {
  const { retrieve = true, judge = true, k1 = 1.2, b = 0.75, calibration = { slope: 0.4, intercept: -2 } } = config ?? {}
  const index = new Index(k1, b)
  ctx.receiver.pairGate({ name: 'bm25-exclude', check: (local, remote) => (excluded(local, remote) ? 'REJECT_EXCLUDED_KEYWORD' : null) })
  if (retrieve) {
    ctx.receiver.retriever({
      name,
      rank(local, remotes, { corpus }) {
        index.load(corpus)
        const side = localSide(local)
        const [query, doc] = [toQuery(side), toDoc(side)]
        return remotes
          .map((remote) => ({ id: remote.id, score: index.score(query, index.doc(remote)) + index.score(index.query(remote), doc) }))
          .filter((hit) => hit.score > 0)
          .sort((x, y) => y.score - x.score)
          .map((hit) => hit.id)
      },
    })
  }
  if (judge) {
    ctx.receiver.judge({
      name,
      judge(local, remote, { corpus }) {
        index.load(corpus)
        const q = (score: number) => sigmoid(calibration.slope * score + calibration.intercept)
        const localToRemote = q(index.score(toQuery(localSide(local)), index.doc(remote)))
        const remoteToLocal = q(index.score(index.query(remote), toDoc(localSide(local))))
        return { localToRemote, remoteToLocal, confidence: certainty(localToRemote, remoteToLocal) }
      },
    })
  }
}
