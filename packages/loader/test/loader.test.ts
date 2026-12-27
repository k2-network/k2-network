import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { Embedder } from '@k2-network/core'
import { createK2, pluginModules } from '../src/index.ts'

const modules: Record<string, any> = {
  '@k2-network/plugin-consumer': { name: 'consumer', inject: ['receiver', 'embedder'], apply: (ctx: any) => void ctx.receiver.pairGate({ name: 'c', check: () => null }) },
  '@k2-network/plugin-provider': { name: 'provider', apply: async (ctx: any) => {
    await new Promise((r) => setTimeout(r, 5))
    await ctx.use(class extends Embedder { model = 'fake'; async embed(t: string[]) { return t.map(() => [1]) } })
  } },
}
const importer = async (s: string) => modules[s] ?? Promise.reject(Object.assign(new Error(`Cannot find package '${s}'`), { code: 'ERR_MODULE_NOT_FOUND' }))

test('plugin names resolve like Koishi names', () => {
  assert.deepEqual(pluginModules('bm25', '.'), ['@k2-network/plugin-bm25', 'k2-network-plugin-bm25'])
  assert.deepEqual(pluginModules('@me/taste', '.'), ['@me/k2-network-plugin-taste', '@me/taste'])
})
test('a consumer may be listed before its provider', async () => {
  const root = await createK2({ plugins: { consumer: {}, provider: {} } }, '.', importer)
  assert.deepEqual(root.receiver.describe().pairGates, ['c'])
  await root.fiber.dispose()
})
test('missing services, missing plugins and disabled plugins', async () => {
  await assert.rejects(createK2({ plugins: { consumer: {} } }, '.', importer), /embedder/)
  await assert.rejects(createK2({ plugins: { nope: {} } }, '.', importer), /plugin "nope" not found/)
  const root = await createK2({ plugins: { '~nope': {} } }, '.', importer)
  await root.fiber.dispose()
})
test('a user plugin loads from a local file', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'k2-'))
  try {
    await writeFile(join(dir, 'mine.mjs'), `export const inject = ['receiver']\nexport function apply(ctx, config) { ctx.receiver.judge({ name: config.as, judge: () => ({ localToRemote: 1, remoteToLocal: 1, confidence: 1 }) }) }\n`)
    const root = await createK2({ plugins: { './mine.mjs': { as: 'mine' } } }, dir)
    assert.deepEqual(root.receiver.describe().judges, ['mine'])
    await root.fiber.dispose()
  } finally {
    await rm(dir, { recursive: true })
  }
})
