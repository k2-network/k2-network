import { randomUUID } from 'node:crypto'
import { type Context, Service } from 'cordis'
import { generateIntentKey, MAX_TEXT, MIN_TEXT, toEnvelope, type GossipEnvelope, type IntentDraft, type IntentKeyPair, type LocalIntent } from '@k2-network/protocol'
import { K2Error } from './errors.ts'
import { type Named, Registry } from './registry.ts'

/** An intent under construction: `role` and `publicText` are filled in by encoders. */
export type ComposingIntent = Omit<LocalIntent, 'role' | 'publicText'> & Partial<Pick<LocalIntent, 'role' | 'publicText'>>

/** One step of stage A. Steps run by ascending `order`, each seeing the previous result. */
export interface Encoder extends Named {
  encode(intent: ComposingIntent, signal?: AbortSignal): ComposingIntent | Promise<ComposingIntent>
}

const DAY = 86_400_000

/** Stage A and B: turns what an actor writes into a local intent and a public envelope. */
export class Transmitter extends Service {
  private readonly encoders = new Registry<Encoder>('encoder')
  private readonly keys = new Map<string, IntentKeyPair>()

  constructor(ctx: Context) {
    super(ctx, 'transmitter')
  }

  encoder(encoder: Encoder): () => void {
    return this.encoders.register(this.ctx, encoder)
  }

  describe(): { encoders: string[] } {
    return { encoders: this.encoders.names() }
  }

  async compose(draft: IntentDraft, signal?: AbortSignal): Promise<LocalIntent> {
    const rawText = draft.rawText.trim()
    if (rawText.length < MIN_TEXT || rawText.length > MAX_TEXT) throw new K2Error('INVALID_INPUT', `text must have ${MIN_TEXT} to ${MAX_TEXT} characters`)
    const now = Date.now()
    let intent: ComposingIntent = {
      id: randomUUID(),
      actorId: draft.actorId,
      rawText,
      language: draft.language ?? 'vi',
      createdAt: new Date(now).toISOString(),
      expiresAt: draft.expiresAt ?? new Date(now + 30 * DAY).toISOString(),
      status: 'active',
      rev: 1,
      constraints: { price: null, geo: null, time: null },
      kw: [],
      kwOpp: [],
      kwExclude: [],
      statements: [],
      route: [],
    }
    for (const encoder of this.encoders.list()) intent = await encoder.encode(intent, signal)
    const { role, publicText } = intent
    if (!role || !publicText) throw new K2Error('NON_INTENT', 'no encoder found an offer or a need')
    return { ...intent, role, publicText }
  }

  /** Sign the public projection. Revisions of one intent keep its key. */
  publish(intent: LocalIntent): GossipEnvelope {
    const key = this.keys.get(intent.id) ?? generateIntentKey()
    const envelope = toEnvelope(intent, key)
    this.keys.set(intent.id, key)
    return envelope
  }

  /** Whether an envelope was signed by one of our own intents. */
  owns(intentKey: string): boolean {
    return [...this.keys.values()].some((key) => key.publicKey === intentKey)
  }
}

declare module 'cordis' {
  interface Context {
    transmitter: Transmitter
  }
}
