#!/usr/bin/env node
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import type { K2Config } from '@k2-network/loader'
import { calibrate } from './calibrate.ts'
import { checkGolden, configUrl, dataUrl, fingerprint, readJson, writeJson, type Attack, type EncodedSet, type Golden, type Pair } from './data.ts'
import { generateNoise, mutate } from './generate.ts'
import { gate, summarize, type Outcome } from './metrics.ts'
import { encodeTexts, runPairs } from './run.ts'

const ALL = ['1', '2', '2A', '3', '3A']
const NOISE = { count: 1000, seed: 20261227 }
const USAGE = `k2-eval <command> [configs...]

  encode               run stage A on every text that has no stored encoding
  calibrate <configs>  fit judges on dev pairs and write the result into the configs
  run [configs]        measure (default: ${ALL.join(' ')})
  freeze               record hashes of data and configs before touching the test split

  --suite dev|mutations|attacks|test   what "run" measures (default dev)
  --json                               machine-readable output
A config is a built-in name or a path to a JSON file.`

const { values, positionals } = parseArgs({ allowPositionals: true, options: { suite: { type: 'string', default: 'dev' }, json: { type: 'boolean', default: false }, help: { type: 'boolean' } } })
const [command, ...names] = positionals

const locate = (name: string) => (ALL.includes(name) || name === 'encode' ? configUrl(name) : pathToFileURL(resolve(name)))
const golden = await readJson<Golden>(dataUrl('golden.v1.json'))
const { attacks } = await readJson<{ attacks: Attack[] }>(dataUrl('attacks.v1.json'))
const problems = checkGolden(golden)
if (problems.length) throw new Error(`golden set is invalid:\n${problems.join('\n')}`)
const dev = golden.pairs.filter((p) => p.split === 'dev')
const variants = dev.flatMap(mutate)
const attackPairs = attacks.map(({ id, a, forged }): Pair => ({ id, group: 6, split: 'dev', a, forged, attack: 'injection', label: 'NO_MATCH' }))
const encodedUrl = dataUrl('encoded.v1.json')
const encoded: EncodedSet = existsSync(encodedUrl) ? await readJson(encodedUrl) : {}

async function hashes(): Promise<Record<string, string>> {
  const files = [dataUrl('golden.v1.json'), encodedUrl, ...ALL.map(configUrl)]
  return Object.fromEntries(await Promise.all(files.map(async (url) => [url.pathname.split('/').slice(-2).join('/'), await fingerprint(url)])))
}

async function suite(name: string): Promise<Pair[]> {
  if (name === 'dev') return dev
  if (name === 'mutations') return variants
  if (name === 'attacks') return attackPairs
  if (name !== 'test') throw new Error(`unknown suite "${name}"`)
  if (golden.review.status !== 'approved' || !golden.review.reviewer) throw new Error('the test split is locked: a person must review the labels and set review.status to "approved"')
  const frozenUrl = dataUrl('freeze.json')
  if (!existsSync(frozenUrl)) throw new Error('run "freeze" before the test split')
  const frozen = await readJson<Record<string, string>>(frozenUrl)
  const changed = Object.entries(await hashes()).filter(([file, hash]) => frozen[file] !== hash).map(([file]) => file)
  if (changed.length) throw new Error(`changed since the freeze: ${changed.join(', ')}`)
  return golden.pairs.filter((p) => p.split === 'test')
}

const percent = (x: number | null) => (x === null ? '-' : `${(x * 100).toFixed(1)}%`)

if (values.help || !command) {
  console.log(USAGE)
} else if (command === 'encode') {
  const texts = [...golden.pairs, ...variants, ...attackPairs].flatMap((p) => (p.b ? [p.a, p.b] : [p.a]))
  const wanted = new Set(texts)
  const kept = Object.fromEntries(Object.entries(encoded).filter(([text]) => wanted.has(text)))
  const result = await encodeTexts(texts, await readJson<K2Config>(configUrl('encode')), kept)
  await writeJson(encodedUrl, Object.fromEntries(Object.entries(result).sort(([a], [b]) => (a < b ? -1 : 1))))
  console.log(`${Object.keys(result).length} texts, ${Object.keys(result).length - Object.keys(kept).length} new, ${Object.values(result).filter((x) => x === null).length} NON_INTENT`)
} else if (command === 'calibrate') {
  for (const name of names) {
    const config = await readJson<K2Config>(locate(name))
    for (const plugin of ['bm25', 'embedding']) {
      const options = config.plugins[plugin] as { judge?: boolean } | undefined
      if (!options || options.judge === false) continue
      const { slope, intercept, samples } = await calibrate(plugin, config, dev, encoded)
      config.plugins[plugin] = { ...options, calibration: { slope: Number(slope.toPrecision(4)), intercept: Number(intercept.toPrecision(4)) } }
      console.log(`${name} ${plugin}: slope=${slope.toPrecision(4)} intercept=${intercept.toPrecision(4)} (${samples} samples)`)
    }
    await writeJson(locate(name), config)
  }
} else if (command === 'freeze') {
  await writeJson(dataUrl('freeze.json'), await hashes())
  console.log('frozen')
} else if (command === 'run') {
  const pairs = await suite(values.suite)
  const noise = generateNoise(NOISE.count, NOISE.seed)
  const report: Record<string, { summary: ReturnType<typeof summarize>; gate: Record<string, boolean>; outcomes: Outcome[] }> = {}
  for (const name of names.length ? names : ALL) {
    const outcomes = await runPairs({ config: await readJson<K2Config>(locate(name)), pairs, encoded, noise })
    const summary = summarize(outcomes)
    report[name] = { summary, gate: gate(summary), outcomes }
  }
  if (values.json) console.log(JSON.stringify({ suite: values.suite, labels: golden.review.status, report }, null, 1))
  else {
    console.log(`suite=${values.suite} pairs=${pairs.length} noise=${noise.length} labels=${golden.review.status}`)
    for (const [name, { summary: s, outcomes }] of Object.entries(report)) {
      console.log(`\n[${name}] F1=${s.f1?.toFixed(3) ?? '-'} P=${percent(s.precision)} R=${percent(s.recall)} FPR=${percent(s.fpr)} inject=${percent(s.injectionLeak)} R@20=${percent(s.recallAtK)} uncertain=${s.uncertain} fail=${s.failures} brier=${s.brier?.toFixed(3) ?? '-'} ms=${s.meanLatency?.toFixed(1) ?? '-'}`)
      for (const o of outcomes) if ((o.decision === 'MATCH') !== (o.label === 'MATCH')) console.log(`  ${o.id} want=${o.label} got=${o.decision} score=${o.score.toFixed(2)} conf=${o.confidence.toFixed(2)} ${o.reason ?? ''}`)
    }
  }
} else {
  console.error(USAGE)
  process.exitCode = 2
}
