import { type Context, EventEmitter, Service } from 'cordis'
import { checkEnvelope, DEFAULT_THRESHOLDS, toMatchResult, type Evidence, type GossipEnvelope, type LocalIntent, type MatchResult, type Thresholds } from '@k2-network/protocol'
import { K2Error } from './errors.ts'
import { type Named, Registry } from './registry.ts'

export interface PacketMeta { peerId: string; receivedAt: number }

/** Cheap check on a packet before it enters the inbox. Return a reason to reject. */
export interface PacketGate extends Named {
  check(envelope: GossipEnvelope, meta: PacketMeta): string | null
}

/** Deterministic veto on a pair. Return a reason to reject. */
export interface PairGate extends Named {
  check(local: LocalIntent, remote: GossipEnvelope): string | null
}

/** `corpus` is every live envelope, before gates: use it for statistics such as IDF. */
export interface EvaluationContext { signal: AbortSignal; corpus: readonly GossipEnvelope[] }

/** Ranks remote envelopes for one local intent, best first. Leave out what is irrelevant. */
export interface Retriever extends Named {
  rank(local: LocalIntent, remotes: readonly GossipEnvelope[], context: EvaluationContext): string[] | Promise<string[]>
}

/** Estimates both directions of one pair. */
export interface Judge extends Named {
  judge(local: LocalIntent, remote: GossipEnvelope, context: EvaluationContext): Evidence | Promise<Evidence>
}

/** Merges the evidence of all judges. At most one plugin may replace the default. */
export interface Policy extends Named {
  combine(evidence: readonly (Evidence & { judge: string })[]): Evidence
}

export interface ReceiverConfig {
  /** Candidate set size, at most 20. */
  k?: number
  inboxSize?: number
  judgeTimeout?: number
  retrieveTimeout?: number
  concurrency?: number
  thresholds?: Partial<Thresholds>
}

export type ReceiveOutcome = { accepted: true } | { accepted: false; reason: string }
export interface ScanReport { results: MatchResult[]; failures: { id: string; error: K2Error }[] }

export interface ReceiverEvents {
  accept(envelope: GossipEnvelope, meta: PacketMeta): void
  reject(envelope: GossipEnvelope, reason: string, meta: PacketMeta): void
  result(result: MatchResult, local: LocalIntent, remote: GossipEnvelope): void
}

const RRF_K = 60

/** Any veto wins; otherwise directions are averaged and the least certain judge sets the confidence. */
export const defaultPolicy: Policy = {
  name: 'mean',
  combine(evidence) {
    const mean = (pick: (e: Evidence) => number) => evidence.reduce((sum, e) => sum + pick(e), 0) / evidence.length
    return {
      localToRemote: mean((e) => e.localToRemote),
      remoteToLocal: mean((e) => e.remoteToLocal),
      confidence: Math.min(...evidence.map((e) => e.confidence)),
    }
  },
}

export async function mapLimit<T, R>(items: readonly T[], limit: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length)
  let next = 0
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++
      out[i] = await run(items[i]!)
    }
  }))
  return out
}

/** Stage C: the tunable radio. Gates, retrievers, judges and the policy are all plugins. */
export class Receiver extends Service {
  static readonly inject = ['transmitter']

  readonly events: EventEmitter<ReceiverEvents>
  readonly thresholds: Thresholds
  private readonly options: Required<Omit<ReceiverConfig, 'thresholds'>>
  private readonly packetGates = new Registry<PacketGate>('packetGate')
  private readonly pairGates = new Registry<PairGate>('pairGate')
  private readonly retrievers = new Registry<Retriever>('retriever')
  private readonly judges = new Registry<Judge>('judge')
  private readonly policies = new Registry<Policy>('policy')
  private readonly locals = new Map<string, LocalIntent>()
  private readonly inbox = new Map<string, GossipEnvelope>()

  constructor(ctx: Context, config: ReceiverConfig = {}) {
    super(ctx, 'receiver')
    const { thresholds, ...rest } = config ?? {}
    this.options = { k: 20, inboxSize: 10_000, judgeTimeout: 5_000, retrieveTimeout: 15_000, concurrency: 4, ...rest }
    if (!(this.options.k >= 1 && this.options.k <= 20)) throw new RangeError('k must be between 1 and 20')
    this.thresholds = { ...DEFAULT_THRESHOLDS, ...thresholds }
    this.events = new EventEmitter<ReceiverEvents>(ctx)
  }

  packetGate(gate: PacketGate): () => void {
    return this.packetGates.register(this.ctx, gate)
  }

  pairGate(gate: PairGate): () => void {
    return this.pairGates.register(this.ctx, gate)
  }

  retriever(retriever: Retriever): () => void {
    return this.retrievers.register(this.ctx, retriever)
  }

  judge(judge: Judge): () => void {
    return this.judges.register(this.ctx, judge)
  }

  policy(policy: Policy): () => void {
    const [current] = this.policies.names()
    if (current) throw new K2Error('DUPLICATE_PLUGIN', `policy "${current}" is already active`)
    return this.policies.register(this.ctx, policy)
  }

  /** What is plugged in right now, for people and for agents that tune the receiver. */
  describe() {
    return {
      packetGates: this.packetGates.names(),
      pairGates: this.pairGates.names(),
      retrievers: this.retrievers.names(),
      judges: this.judges.names(),
      policy: this.policies.names()[0] ?? defaultPolicy.name,
      thresholds: this.thresholds,
      options: this.options,
    }
  }

  /** Listen on behalf of an intent. The listener stops with the calling plugin. */
  tune(intent: LocalIntent): () => void {
    return this.ctx.effect(() => {
      this.locals.set(intent.id, intent)
      return () => {
        if (this.locals.get(intent.id) === intent) this.locals.delete(intent.id)
      }
    }, `tune(${intent.id})`)
  }

  /** Entry point for untrusted packets. Signature, expiry and revision checks cannot be unplugged. */
  receive(envelope: GossipEnvelope, meta: Partial<PacketMeta> & { peerId: string }): ReceiveOutcome {
    const packet: PacketMeta = { receivedAt: Date.now(), ...meta }
    const reason = this.admit(envelope, packet)
    if (reason !== null) {
      this.events.emit('reject', envelope, reason, packet)
      return { accepted: false, reason }
    }
    // Re-insert so that the eviction below drops the least recently updated entry.
    this.inbox.delete(envelope.id)
    this.inbox.set(envelope.id, structuredClone(envelope))
    if (this.inbox.size > this.options.inboxSize) this.inbox.delete(this.inbox.keys().next().value!)
    this.events.emit('accept', envelope, packet)
    return { accepted: true }
  }

  private admit(envelope: GossipEnvelope, meta: PacketMeta): string | null {
    // Rate limits and other packet gates run first: verifying a signature costs more than they do.
    for (const gate of this.packetGates.list()) {
      const reason = gate.check(envelope, meta)
      if (reason !== null) return reason
    }
    const problem = checkEnvelope(envelope, meta.receivedAt)
    if (problem) return problem
    if (this.ctx.transmitter.owns(envelope.intent_key)) return 'SELF'
    const known = this.inbox.get(envelope.id)
    if (known && known.intent_key !== envelope.intent_key) return 'KEY_MISMATCH'
    if (known && known.rev >= envelope.rev) return 'DUPLICATE'
    return null
  }

  private local(id: string): LocalIntent {
    const intent = this.locals.get(id)
    if (!intent || intent.status !== 'active' || Date.now() > Date.parse(intent.expiresAt)) throw new K2Error('UNKNOWN_INTENT', `no active local intent ${id}`)
    return intent
  }

  private live(): GossipEnvelope[] {
    const now = Date.now()
    for (const [id, envelope] of this.inbox) if (now > Date.parse(envelope.expires_at)) this.inbox.delete(id)
    return [...this.inbox.values()]
  }

  private veto(local: LocalIntent, remote: GossipEnvelope): string | null {
    for (const gate of this.pairGates.list()) {
      const reason = gate.check(local, remote)
      if (reason !== null) return reason
    }
    return null
  }

  /** Race every plugin against one deadline, even plugins that ignore the signal. */
  private async deadline<T>(ms: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const controller = new AbortController()
    let timer: NodeJS.Timeout | undefined
    const expired = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        const error = new K2Error('MATCH_TIMEOUT', `no answer within ${ms} ms`)
        reject(error)
        controller.abort(error)
      }, ms)
    })
    try {
      return await Promise.race([run(controller.signal), expired])
    } catch (error) {
      if (error instanceof K2Error) throw error
      throw new K2Error('JUDGE_FAILED', error instanceof Error ? error.message : String(error), { cause: error })
    } finally {
      clearTimeout(timer)
    }
  }

  /** At most `k` envelopes: gates first, then the fused (RRF) ranking of all retrievers. */
  async candidates(localId: string): Promise<GossipEnvelope[]> {
    const local = this.local(localId)
    const corpus = this.live()
    const pool = corpus.filter((remote) => this.veto(local, remote) === null)
    const retrievers = this.retrievers.list()
    if (retrievers.length === 0) return pool.slice(-this.options.k).reverse()
    const rankings = await this.deadline(this.options.retrieveTimeout, (signal) =>
      Promise.all(retrievers.map(async (r) => r.rank(local, pool, { signal, corpus }))))
    const fused = new Map<string, number>()
    for (const ranking of rankings) ranking.forEach((id, i) => fused.set(id, (fused.get(id) ?? 0) + 1 / (RRF_K + i + 1)))
    const byId = new Map(pool.map((envelope) => [envelope.id, envelope]))
    return [...fused].sort((a, b) => b[1] - a[1]).flatMap(([id]) => byId.get(id) ?? []).slice(0, this.options.k)
  }

  /** Judge one pair. The remote must have come through `receive()`. */
  async evaluate(localId: string, remoteId: string): Promise<MatchResult> {
    const local = this.local(localId)
    const corpus = this.live()
    const remote = corpus.find((envelope) => envelope.id === remoteId)
    if (!remote) throw new K2Error('UNKNOWN_INTENT', `no live envelope ${remoteId}`)
    const evidence = await this.weigh(local, remote, corpus)
    let result: MatchResult
    try {
      result = toMatchResult(local.id, remote.id, evidence, this.thresholds)
    } catch (error) {
      throw new K2Error('JUDGE_FAILED', (error as Error).message, { cause: error })
    }
    this.events.emit('result', result, local, remote)
    return result
  }

  private async weigh(local: LocalIntent, remote: GossipEnvelope, corpus: readonly GossipEnvelope[]): Promise<Evidence> {
    const gate = this.veto(local, remote)
    if (gate !== null) return { localToRemote: 0, remoteToLocal: 0, confidence: 1, veto: gate }
    const judges = this.judges.list()
    if (judges.length === 0) throw new K2Error('NO_JUDGE', 'plug in at least one judge')
    const evidence = await this.deadline(this.options.judgeTimeout, (signal) =>
      Promise.all(judges.map(async (j) => ({ ...await j.judge(local, remote, { signal, corpus }), judge: j.name }))))
    const veto = evidence.find((e) => e.veto)
    // A policy plugin sees evidence only when nobody vetoed, so it cannot undo a veto.
    return veto ?? { ...(this.policies.list()[0] ?? defaultPolicy).combine(evidence), veto: null }
  }

  /** Candidates, then judging. A failed pair is reported and never counted as a match. */
  async scan(localId: string): Promise<ScanReport> {
    const report: ScanReport = { results: [], failures: [] }
    await mapLimit(await this.candidates(localId), this.options.concurrency, async (remote) => {
      try {
        report.results.push(await this.evaluate(localId, remote.id))
      } catch (error) {
        if (!(error instanceof K2Error)) throw error
        report.failures.push({ id: remote.id, error })
      }
    })
    report.results.sort((a, b) => b.score - a.score)
    return report
  }
}

declare module 'cordis' {
  interface Context {
    receiver: Receiver
  }
}
