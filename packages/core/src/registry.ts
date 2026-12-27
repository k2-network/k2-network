import type { Context } from 'cordis'
import { K2Error } from './errors.ts'

export interface Named { name: string; order?: number }

/** Named registrations that disappear with the plugin that made them. */
export class Registry<T extends Named> {
  readonly kind: string
  private readonly items = new Map<string, T>()

  constructor(kind: string) {
    this.kind = kind
  }

  /** `ctx` is the context of the registering plugin; unloading it reverts the registration. */
  register(ctx: Context, item: T): () => void {
    return ctx.effect(() => {
      if (this.items.has(item.name)) throw new K2Error('DUPLICATE_PLUGIN', `${this.kind} "${item.name}" is already registered`)
      this.items.set(item.name, item)
      return () => {
        if (this.items.get(item.name) === item) this.items.delete(item.name)
      }
    }, `${this.kind}(${item.name})`)
  }

  /** Ascending `order` (default 0), then registration order. */
  list(): T[] {
    return [...this.items.values()].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
  }

  names(): string[] {
    return this.list().map((item) => item.name)
  }
}
