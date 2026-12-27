import type { Context } from 'cordis'
import type { ComposingIntent } from '@k2-network/core'
import { fold, words } from '@k2-network/protocol'
import { coarsen, parseExclusions, parseGeo, parsePrice, parseRole, parseTime, redact, tidy, withoutPrices } from './parse.ts'

export * from './parse.ts'
export const name = 'encoder-rules'
export const inject = ['transmitter']

const STOP = new Set('toi minh em anh chi ban mua can tim kiem thue cho va la co cua voi de duoc muon mot cac nhung nguoi gia trieu tr k khong nhung ma o tai thi nay do ai gi nao moi cung'.split(' '))

export function encode(intent: ComposingIntent): ComposingIntent {
  const clean = redact(intent.rawText.normalize('NFC'))
  const role = intent.role ?? parseRole(clean)
  if (!role) return intent
  const priced = role === 'offer' || role === 'need' ? parsePrice(clean, role) : null
  const publicText = tidy(coarsen(role === 'need' ? withoutPrices(clean) : clean))
  const kw = [...new Set(words(publicText).filter((word) => word.length > 1 && !STOP.has(word)))]
  const exclude = parseExclusions(clean)
  const rejected = new Set(exclude.flatMap((item) => item.split('_')))
  return {
    ...intent,
    role,
    publicText,
    constraints: { price: priced?.range ?? null, geo: parseGeo(fold(clean)), time: parseTime(clean) },
    kw: kw.filter((word) => !rejected.has(word)).slice(0, 8),
    kwExclude: exclude,
    statements: exclude.map((item) => `Thứ mà bên kia đưa ra không phải là ${item.replaceAll('_', ' ')}`),
  }
}

export function apply(ctx: Context): void {
  ctx.transmitter.encoder({ name, order: 0, encode })
}
