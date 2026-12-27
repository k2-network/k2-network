import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createClient } from '../src/index.ts'

const reply = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status })
const script = (...replies: Response[]) => {
  const calls: unknown[] = []
  return { calls, fetch: (async (...args: unknown[]) => (calls.push(args), replies.shift()!)) as typeof fetch }
}

test('retries a dropped connection, then gives up', async () => {
  let calls = 0
  const flaky = (failures: number) => (async () => {
    if (calls++ < failures) throw new TypeError('fetch failed')
    return reply(200, { success: true, result: 'ok' })
  }) as typeof fetch
  assert.equal(await createClient('a', 't', 1, flaky(1))('m', {}), 'ok')
  calls = 0
  await assert.rejects(createClient('a', 't', 1, flaky(9))('m', {}), /fetch failed/)
  assert.equal(calls, 2)
})

test('retries overload, not client errors, and never prints the token', async () => {
  const busy = script(reply(429), reply(200, { success: true, result: 'ok' }))
  assert.equal(await createClient('acc', 'secret-token', 2, busy.fetch)('m', {}), 'ok')
  assert.equal(busy.calls.length, 2)
  const denied = script(reply(401, { errors: ['no'] }))
  await assert.rejects(createClient('acc', 'secret-token', 2, denied.fetch)('m', {}), (e: Error) => /401/.test(e.message) && !e.message.includes('secret-token'))
  assert.equal(denied.calls.length, 1)
})
