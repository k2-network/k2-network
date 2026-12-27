import type { Context } from 'cordis'
import type {} from '@k2-network/core'
import type { GossipEnvelope, HardConstraints, LocalIntent, Role } from '@k2-network/protocol'

export const name = 'gates'
export const inject = ['receiver']

export interface Config {
  /** Packets accepted per relaying peer per minute. */
  packetsPerMinute?: number
  /** Peers remembered by the rate limiter. */
  maxPeers?: number
}

const COMPATIBLE: Record<Role, readonly Role[]> = {
  offer: ['need', 'exchange'],
  need: ['offer', 'exchange'],
  exchange: ['offer', 'need', 'exchange'],
  resonance: ['resonance'],
}

export function roleConflict(a: Role, b: Role): boolean {
  return !COMPATIBLE[a].includes(b)
}

const disjoint = (a: string[] = [], b: string[] = []) => a.length > 0 && b.length > 0 && !a.some((x) => b.includes(x))
const region = (code: string) => code.split('-').slice(0, 2).join('-')

/** Compare what both sides state. A missing value never vetoes. */
export function constraintConflict(a: { role: Role; constraints: HardConstraints }, b: { role: Role; constraints: HardConstraints }): 'PRICE' | 'GEO' | 'TIME' | null {
  const [offer, need] = a.role === 'offer' && b.role === 'need' ? [a, b] : a.role === 'need' && b.role === 'offer' ? [b, a] : []
  const floor = offer?.constraints.price?.min
  const budget = need?.constraints.price?.max
  if (floor != null && budget != null && floor > budget) return 'PRICE'
  const [ga, gb] = [a.constraints.geo, b.constraints.geo]
  if (ga && gb && (ga.required || gb.required) && region(ga.code) !== region(gb.code)) return 'GEO'
  const [ta, tb] = [a.constraints.time, b.constraints.time]
  if (ta && tb && (disjoint(ta.days, tb.days) || disjoint(ta.parts, tb.parts))) return 'TIME'
  return null
}

export function apply(ctx: Context, config: Config = {}): void {
  const { packetsPerMinute = 600, maxPeers = 10_000 } = config ?? {}
  const windows = new Map<string, { minute: number; count: number }>()

  ctx.receiver.packetGate({
    name: 'rate-limit',
    order: -100,
    check(_envelope, { peerId, receivedAt }) {
      const minute = Math.floor(receivedAt / 60_000)
      let window = windows.get(peerId)
      if (window?.minute !== minute) {
        windows.delete(peerId)
        if (windows.size >= maxPeers) windows.delete(windows.keys().next().value!)
        windows.set(peerId, window = { minute, count: 0 })
      }
      return ++window.count > packetsPerMinute ? 'RATE_LIMIT' : null
    },
  })
  ctx.receiver.pairGate({
    name: 'role',
    order: -20,
    check: (local, remote) => (roleConflict(local.role, remote.role) ? 'REJECT_ROLE_CONFLICT' : null),
  })
  ctx.receiver.pairGate({
    name: 'constraints',
    order: -10,
    check(local: LocalIntent, remote: GossipEnvelope) {
      const conflict = constraintConflict(local, { role: remote.role, constraints: remote.core_attrs })
      return conflict && `REJECT_HARD_CONSTRAINT:${conflict}`
    },
  })
}
