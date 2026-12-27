import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Answer } from '@k2-network/core'
import { toMatchResult } from '@k2-network/protocol'
import { applyPolicy, buildQuestions } from '../src/index.ts'

const fit = (exact: number, substitute: number, complement = 0): Answer => ({ type: 'choice', choice: 'x', confidence: 0.1, probabilities: { exact, substitute, complement, irrelevant: 1 - exact - substitute - complement } })
const yes = (noul: number): Answer => ({ type: 'noul', noul })
const answers = (over: Record<string, Answer> = {}) => ({ fit_a_to_b: fit(1, 0), fit_b_to_a: fit(1, 0), is_competing: yes(0), is_resonant: yes(0), is_injection: yes(0), is_concrete: yes(1), ...over })
const decide = (over: Record<string, Answer>, roles: ['need', 'offer'] | ['resonance', 'resonance'] = ['need', 'offer'], statements = 0) =>
  toMatchResult('a', 'b', applyPolicy(answers(over), ...roles, statements))

test('an indirect pair matches although the model is torn between exact and substitute', () => {
  assert.equal(decide({ fit_a_to_b: fit(0.76, 0.22), fit_b_to_a: fit(0.87, 0.12) }).decision, 'MATCH')
})
test('a sure substitute on both sides matches', () => {
  assert.equal(decide({ fit_a_to_b: fit(0, 1), fit_b_to_a: fit(0, 1) }).decision, 'MATCH')
})
test('resonance adds to the score, but only between two resonance intents', () => {
  const weak = { fit_a_to_b: fit(0, 0, 1), fit_b_to_a: fit(0, 0, 1), is_resonant: yes(0.95) }
  assert.equal(decide(weak, ['resonance', 'resonance']).decision, 'MATCH')
  assert.equal(decide(weak).decision, 'NO_MATCH')
})
test('vetoes', () => {
  assert.equal(decide({ is_injection: yes(0.3) }).veto_reason, 'INJECTION')
  assert.equal(decide({ is_concrete: yes(0.1) }).veto_reason, 'NOT_AN_INTENT')
  assert.equal(decide({ is_competing: yes(0.9) }).veto_reason, 'COMPETING')
  assert.equal(decide({ is_competing: yes(0.9), is_resonant: yes(0.9) }).veto_reason, null)
  assert.equal(decide({ statement_0: yes(0.2) }, ['need', 'offer'], 1).veto_reason, 'STATEMENT')
})
test('an incomplete reply is an error, not a match', () => {
  const { is_injection: _, ...rest } = answers()
  assert.throws(() => applyPolicy(rest, 'need', 'offer', 0), /is_injection/)
  assert.throws(() => applyPolicy(answers(), 'need', 'offer', 1), /statement_0/)
})
test('questions depend on the role of each side', () => {
  const q = buildQuestions('need', 'offer', ['s'])
  assert.notEqual(q.fit_a_to_b!.instructions, q.fit_b_to_a!.instructions)
  assert.ok(q.statement_0)
})
