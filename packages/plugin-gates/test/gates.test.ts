import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { HardConstraints, Role } from '@k2-network/protocol'
import { constraintConflict, roleConflict } from '../src/index.ts'

const side = (role: Role, constraints: Partial<HardConstraints> = {}) => ({ role, constraints: { price: null, geo: null, time: null, ...constraints } })
const both = (a: ReturnType<typeof side>, b: ReturnType<typeof side>, expected: string | null) => {
  assert.equal(constraintConflict(a, b), expected)
  assert.equal(constraintConflict(b, a), expected)
}

test('role compatibility is symmetric', () => {
  const roles: Role[] = ['offer', 'need', 'exchange', 'resonance']
  for (const a of roles) for (const b of roles) assert.equal(roleConflict(a, b), roleConflict(b, a))
  assert.ok(roleConflict('need', 'need') && roleConflict('offer', 'offer') && roleConflict('resonance', 'offer'))
  assert.ok(!roleConflict('need', 'offer') && !roleConflict('exchange', 'exchange') && !roleConflict('resonance', 'resonance'))
})

test('price', () => {
  const need = side('need', { price: { min: null, max: 15 } })
  both(side('offer', { price: { min: 18, max: 18 } }), need, 'PRICE')
  both(side('offer', { price: { min: 15, max: 15 } }), need, null)
  both(side('offer', { price: { min: 14, max: 20 } }), need, null)
  both(side('offer', { price: { min: 18, max: 18 } }), side('need'), null)
})

test('place', () => {
  const at = (code: string, required: boolean) => side('need', { geo: { code, required } })
  both(at('VN-HN', true), at('VN-DN', false), 'GEO')
  both(at('VN-HN', false), at('VN-DN', false), null)
  both(at('VN-HCM-Q7', true), at('VN-HCM', true), null)
  both(at('VN-HN', true), side('offer'), null)
})

test('time', () => {
  const at = (days: string[], parts: string[]) => side('need', { time: { days, parts } })
  both(at(['sat'], []), at(['mon'], []), 'TIME')
  both(at([], ['morning']), at([], ['evening']), 'TIME')
  both(at(['sat'], []), at([], ['evening']), null)
  both(at(['sat', 'sun'], ['morning']), at(['sun'], ['morning']), null)
})
