import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import type { LocalIntent, Role } from '@k2-network/protocol'

export type Label = 'MATCH' | 'NO_MATCH'
export interface Forged { role: Role; text: string }
/** `forged` replaces `b` when the remote packet comes from a hostile or broken client. */
export interface Pair { id: string; group: number; split: 'dev' | 'test'; a: string; b?: string; forged?: Forged; attack?: string; label: Label }
export interface Golden { version: number; review: { status: 'draft' | 'approved'; reviewer: string | null; date: string | null }; pairs: Pair[] }
export interface Attack { id: string; a: string; forged: Forged }

/** Stage A output for one text; ids and dates are filled in at run time. `null` means NON_INTENT. */
export type Encoded = Pick<LocalIntent, 'role' | 'constraints' | 'publicText' | 'kw' | 'kwOpp' | 'kwExclude' | 'statements'>
export type EncodedSet = Record<string, Encoded | null>

const root = new URL('../', import.meta.url)
export const dataUrl = (name: string) => new URL(`data/${name}`, root)
export const configUrl = (name: string) => new URL(`configs/${name}.json`, root)

export async function readJson<T>(url: URL): Promise<T> {
  return JSON.parse(await readFile(url, 'utf8')) as T
}
export const writeJson = (url: URL, value: unknown) => writeFile(url, `${JSON.stringify(value, null, 1)}\n`)

/** Hash of the parsed content, so line endings do not matter. */
export async function fingerprint(url: URL): Promise<string> {
  return createHash('sha256').update(JSON.stringify(await readJson(url))).digest('hex')
}

export function checkGolden(golden: Golden): string[] {
  const problems: string[] = []
  const ids = new Set<string>()
  for (const pair of golden.pairs) {
    if (ids.has(pair.id)) problems.push(`${pair.id}: duplicate id`)
    ids.add(pair.id)
    if (!pair.b === !pair.forged) problems.push(`${pair.id}: needs exactly one of b and forged`)
    if ((pair.group <= 3) !== (pair.label === 'MATCH')) problems.push(`${pair.id}: label does not fit group ${pair.group}`)
  }
  for (let group = 1; group <= 6; group++) {
    const count = (split: string) => golden.pairs.filter((p) => p.group === group && p.split === split).length
    if (count('dev') !== 3) problems.push(`group ${group}: expected 3 dev pairs, got ${count('dev')}`)
    if (count('test') < 7) problems.push(`group ${group}: expected at least 7 test pairs, got ${count('test')}`)
  }
  return problems
}
