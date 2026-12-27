import { type Context, Service } from 'cordis'

/** Turns text into vectors. Implement it to bring your own embedding model. */
export abstract class Embedder extends Service {
  abstract readonly model: string
  constructor(ctx: Context) {
    super(ctx, 'embedder')
  }
  abstract embed(texts: string[], signal?: AbortSignal): Promise<number[][]>
}

export type Question =
  | { type: 'noul'; instructions: string }
  | { type: 'choice'; instructions: string; criteria: Record<string, string> }
export type Answer =
  | { type: 'noul'; noul: number }
  | { type: 'choice'; choice: string; probabilities: Record<string, number>; confidence: number }

/** A one-pass decision model: typed questions in, probabilities out. */
export abstract class SystemOne extends Service {
  abstract readonly model: string
  constructor(ctx: Context) {
    super(ctx, 'systemOne')
  }
  abstract ask(state: unknown, questions: Record<string, Question>, signal?: AbortSignal): Promise<Record<string, Answer>>
}

/** A text model that returns JSON following a schema. */
export abstract class TextModel extends Service {
  abstract readonly model: string
  constructor(ctx: Context) {
    super(ctx, 'textModel')
  }
  abstract json(system: string, user: string, schema: object, signal?: AbortSignal): Promise<unknown>
}

declare module 'cordis' {
  interface Context {
    embedder: Embedder
    systemOne: SystemOne
    textModel: TextModel
  }
}
