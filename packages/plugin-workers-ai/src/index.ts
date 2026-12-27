import type { Context } from 'cordis'
import { type Answer, Embedder, type Question, SystemOne, TextModel } from '@k2-network/core'

export const name = 'workers-ai'

export interface Config {
  /** Names of the environment variables. Secrets never go into a config file. */
  accountIdEnv?: string
  tokenEnv?: string
  /** Set a model to `false` to leave that service to another provider plugin. */
  embedder?: string | false
  systemOne?: string | false
  textModel?: string | false
  retries?: number
  fetch?: typeof fetch
}

type Run = (model: string, input: object, signal?: AbortSignal) => Promise<any>

export function createClient(account: string, token: string, retries = 2, request: typeof fetch = fetch): Run {
  return async (model, input, signal) => {
    for (let attempt = 0; ; attempt++) {
      const last = attempt >= retries
      const response = await request(`https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${model}`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
        signal: signal ?? null,
      }).catch((error: unknown) => {
        if (last || signal?.aborted) throw error
        return null
      })
      if (response?.ok) {
        const body = await response.json() as { success: boolean; result: unknown }
        if (!body.success) throw new Error(`${model} reported a failure`)
        return body.result
      }
      const retriable = !response || response.status === 429 || response.status >= 500
      if (response && (!retriable || last)) throw new Error(`${model} answered HTTP ${response.status}: ${(await response.text()).slice(0, 200)}`)
      await response?.body?.cancel()
      await new Promise((resolve) => setTimeout(resolve, 300 * 2 ** attempt))
      signal?.throwIfAborted()
    }
  }
}

const EMBED_BATCH = 100

export async function apply(ctx: Context, config: Config = {}): Promise<void> {
  const {
    accountIdEnv = 'CLOUDFLARE_ACCOUNT_ID', tokenEnv = 'CLOUDFLARE_API_TOKEN',
    embedder = '@cf/baai/bge-m3', systemOne = '@cf/cloudflare/clef-2', textModel = '@cf/google/gemma-4-26b-a4b-it',
  } = config ?? {}
  const account = process.env[accountIdEnv]
  const token = process.env[tokenEnv]
  if (!account || !token) throw new Error(`set ${accountIdEnv} and ${tokenEnv} to use Workers AI`)
  const run = createClient(account, token, config?.retries, config?.fetch)

  if (embedder) {
    const model: string = embedder
    await ctx.use(class WorkersAiEmbedder extends Embedder {
      readonly model = model
      async embed(texts: string[], signal?: AbortSignal): Promise<number[][]> {
        const batches = Array.from({ length: Math.ceil(texts.length / EMBED_BATCH) }, (_, i) => texts.slice(i * EMBED_BATCH, (i + 1) * EMBED_BATCH))
        const results = await Promise.all(batches.map((text) => run(model, { text }, signal)))
        return results.flatMap((result) => result.data as number[][])
      }
    })
  }
  if (systemOne) {
    const model: string = systemOne
    await ctx.use(class WorkersAiSystemOne extends SystemOne {
      readonly model = model
      async ask(state: unknown, questions: Record<string, Question>, signal?: AbortSignal): Promise<Record<string, Answer>> {
        return (await run(model, { model: model.split('/').pop(), state, questions }, signal)).answers
      }
    })
  }
  if (textModel) {
    const model: string = textModel
    await ctx.use(class WorkersAiTextModel extends TextModel {
      readonly model = model
      async json(system: string, user: string, schema: object, signal?: AbortSignal): Promise<unknown> {
        const result = await run(model, {
          messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
          response_format: { type: 'json_schema', json_schema: { name: 'reply', schema } },
          temperature: 0,
          max_tokens: 1024,
          // Reasoning would spend the whole budget before the first JSON token.
          chat_template_kwargs: { enable_thinking: false },
        }, signal)
        const content = result.response ?? result.choices?.[0]?.message?.content
        return typeof content === 'string' ? JSON.parse(content.replace(/^\s*```(?:json)?|```\s*$/g, '')) : content
      }
    })
  }
}
