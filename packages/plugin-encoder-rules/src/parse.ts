import { fold, type GeoConstraint, type PriceRange, type Role, type TimeConstraint } from '@k2-network/protocol'

const UNIT: Record<string, number> = { k: 1e3, nghin: 1e3, ngan: 1e3, tr: 1e6, trieu: 1e6, cu: 1e6, m: 1e6, ty: 1e9, ti: 1e9 }
const AMOUNT = String.raw`(\d+(?:[.,]\d+)*)\s*(chuc\s+)?(trieu|tr|cu|nghin|ngan|ty|ti|k|m)(?![a-z])\s*(ruoi|\d{1,3}(?![\d.,]*\s*(?:trieu|tr|cu|k|nghin|ngan|gb|inch)))?`
const BARE = String.raw`\d+(?:[.,]\d+)*`

function amount(number: string, tens: string | undefined, unit: string, tail: string | undefined): number {
  const scale = UNIT[unit]!
  const base = Number(number.replace(',', '.')) * (tens ? 10 : 1)
  // "1tr5" is 1.5 million, "1tr250" is 1.25 million.
  const rest = tail === 'ruoi' ? 0.5 : tail ? Number(`0.${tail}`) : 0
  return Math.round((base + rest) * scale)
}

export interface PriceMention { range: PriceRange; start: number; end: number }

const LEAD = 'duoi|toi da|khong qua|max|den|tren|toi thieu|it nhat|tu|gia|ngan sach|tam|khoang|budget'
const SPAN = new RegExp(`(?<![\\p{L}\\p{N}])(?:(?:tu|gia|ngan sach|tam|khoang)\\s+)*(${BARE})\\s*(?:trieu|tr|cu|k|nghin|ngan)?\\s*(?:-|den|toi)\\s*${AMOUNT}`, 'gu')
const SINGLE = new RegExp(`(?<![\\p{L}\\p{N}])((?:(?:${LEAD})\\s+)*)${AMOUNT}`, 'gu')

/** "củ" is slang for million, "cũ" means used. Without diacritics only a price word before it settles that. */
function isMoney(text: string, match: RegExpExecArray, unit: string, lead: string): boolean {
  if (unit !== 'cu') return true
  const original = text.slice(match.index, match.index + match[0].length).toLowerCase()
  if (/c[uúùủũụ](?!\p{L})/u.exec(original)?.[0] === 'củ') return true
  return lead !== '' && fold(text) === text.toLowerCase()
}

/** First price mention. Offsets refer to `text`, which must be NFC. */
export function parsePrice(text: string, role: Role): PriceMention | null {
  const folded = fold(text)
  if (folded.length !== text.length) throw new Error('text must be NFC normalized')
  for (const m of folded.matchAll(SPAN)) {
    if (!isMoney(text, m, m[4]!, '')) continue
    const max = amount(m[2]!, m[3], m[4]!, m[5])
    const min = Math.round(Number(m[1]!.replace(',', '.')) * UNIT[m[4]!]!)
    if (min <= max) return { range: role === 'need' ? { min: null, max } : { min, max }, start: m.index, end: m.index + m[0].length }
  }
  for (const m of folded.matchAll(SINGLE)) {
    const lead = m[1]!.trim()
    if (!isMoney(text, m, m[4]!, lead)) continue
    const value = amount(m[2]!, m[3], m[4]!, m[5])
    const floor = /(?:tren|toi thieu|it nhat|tu)$/.test(lead)
    const range = role === 'need' ? { min: null, max: floor ? null : value } : { min: value, max: floor ? null : value }
    return { range, start: m.index, end: m.index + m[0].length }
  }
  return null
}

/** Cut out every price, so no part of a budget is published. */
export function withoutPrices(text: string): string {
  let rest = text
  for (let mention = parsePrice(rest, 'need'); mention; mention = parsePrice(rest, 'need')) rest = `${rest.slice(0, mention.start)} , ${rest.slice(mention.end)}`
  return rest
}

const PLACES: [RegExp, string][] = [
  [/\b(?:ha noi|hn|cau giay|dong da|ha dong|thanh xuan|hoan kiem|ba dinh|my dinh)\b/, 'VN-HN'],
  [/\b(?:sai gon|sg|hcm|tphcm|tp hcm|ho chi minh|quan \d{1,2}|q\d{1,2}|thu duc|binh thanh|go vap|tan binh|phu nhuan)\b/, 'VN-HCM'],
  [/\b(?:da nang|dn|hai chau|son tra)\b/, 'VN-DN'],
  [/\b(?:hai phong)\b/, 'VN-HP'],
  [/\b(?:can tho|ninh kieu)\b/, 'VN-CT'],
  [/\b(?:hue)\b/, 'VN-HUE'],
  [/\b(?:da lat)\b/, 'VN-LD'],
  [/\b(?:nha trang)\b/, 'VN-KH'],
]
const ANYWHERE = /\b(?:online|remote|tu xa|toan quoc|ship|giao hang tan noi|bat ky dau)\b/

export function parseGeo(folded: string): GeoConstraint | null {
  for (const [pattern, code] of PLACES) {
    const hit = pattern.exec(folded)
    if (!hit) continue
    const district = /\b(?:quan |q)(\d{1,2})\b/.exec(folded)
    return { code: code === 'VN-HCM' && district ? `${code}-Q${district[1]}` : code, required: !ANYWHERE.test(folded) }
  }
  return null
}

const DAYS: [RegExp, string[]][] = [
  [/\bcuoi tuan\b/, ['sat', 'sun']],
  [/\b(?:trong tuan|ngay thuong)\b/, ['mon', 'tue', 'wed', 'thu', 'fri']],
  [/\b(?:thu hai|thu 2|t2)\b/, ['mon']], [/\b(?:thu ba|thu 3|t3)\b/, ['tue']], [/\b(?:thu tu|thu 4|t4)\b/, ['wed']],
  [/\b(?:thu nam|thu 5|t5)\b/, ['thu']], [/\b(?:thu sau|thu 6|t6)\b/, ['fri']], [/\b(?:thu bay|thu 7|t7)\b/, ['sat']], [/\b(?:chu nhat|cn)\b/, ['sun']],
]

/** Parts of the day need their diacritics: folded "tối" (evening) equals "tôi" (I). */
export function parseTime(text: string): TimeConstraint | null {
  const folded = fold(text)
  const lower = text.normalize('NFC').toLowerCase()
  const days = [...new Set(DAYS.flatMap(([pattern, value]) => (pattern.test(folded) ? value : [])))]
  const parts: string[] = []
  if (/(?<!\p{L})(?:buổi sáng|sáng|buoi sang|sang som)(?!\p{L})/u.test(lower)) parts.push('morning')
  if (/(?<!\p{L})(?:buổi chiều|chiều|buoi chieu)(?!\p{L})/u.test(lower)) parts.push('afternoon')
  if (/(?<!\p{L})(?:buổi tối|tối(?! đa| thiểu| ưu| giản| tân| tăm)|buoi toi|moi toi)(?!\p{L})/u.test(lower)) parts.push('evening')
  return days.length || parts.length ? { days, parts } : null
}

const has = (source: string) => new RegExp(String.raw`(?<!\p{L})(?:${source})(?!\p{L})`, 'u')
const RULES: { role: Role; accented: RegExp; plain: RegExp }[] = [
  { role: 'exchange', accented: has('đổi|trao đổi|giao lưu lấy'), plain: has('trao doi|doi lay|muon doi|can doi') },
  { role: 'resonance', accented: has('cùng|rủ|mua chung|đồng hành|co-?founder|đồng sáng lập|bạn học|bạn tập|tìm hội|tìm nhóm|lập nhóm|lập team|cộng đồng'), plain: has('(?:nguoi|ban|nhom|ai|dong doi) cung|cung (?:hoc|tap|lam|choi|di|luyen|doc|chay|nhau)|ru|mua chung|dong hanh|co-?founder|dong sang lap|ban hoc|ban tap|tim hoi|tim nhom|lap nhom|lap team') },
  { role: 'offer', accented: has('bán|cho thuê|thanh lý|pass|sang nhượng|nhượng lại|nhận|cung cấp|dạy kèm|chuyên|tặng|tìm (?:khách|việc|người mua|người thuê)|mình là|em là|tôi là'), plain: has('ban|cho thue|thanh ly|pass|sang nhuong|nhuong lai|nhan|cung cap|day kem|chuyen|tang|tim (?:khach|viec|nguoi mua|nguoi thue)|minh la|em la|toi la') },
  { role: 'need', accented: has('mua|cần|tìm|kiếm|thuê|tuyển|muốn|săn'), plain: has('mua|can|tim|kiem|thue|tuyen|muon|san') },
]

/** Accented patterns first; the folded ones only apply to text typed without diacritics. */
export function parseRole(text: string): Role | null {
  const lower = text.normalize('NFC').toLowerCase()
  const plain = fold(text) === lower
  const hits = RULES.filter((rule) => (plain ? rule.plain : rule.accented).test(lower)).map((rule) => rule.role)
  // "cần mua ... của người bán" and "tìm người bán" are still needs.
  if (hits[0] === 'offer' && /^\s*(?:mình |em |tôi |minh |toi )?(?:đang |dang )?(?:cần|muốn|tìm|can|muon|tim)\s+(?:mua|thuê|tuyển|tìm|người|chỗ|thue|tuyen|tim|nguoi|cho)(?!\p{L})/u.test(lower) && !/(?:tìm|tim) (?:khách|việc|khach|viec|người mua|người thuê|nguoi mua|nguoi thue)/u.test(lower)) return 'need'
  return hits[0] ?? null
}

/** Remove phone numbers, e-mail addresses, bank accounts, links and street addresses. */
export function redact(text: string): string {
  return text
    .replace(/[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/gu, ' ')
    .replace(/(?:https?:\/\/|www\.|(?:fb|facebook|zalo|t)\.(?:com|me)\/)\S+/giu, ' ')
    .replace(/(?:(?:stk|số tài khoản|so tai khoan|tk)\s*:?\s*)\d[\d\s.-]{5,}\d/giu, ' ')
    .replace(/(?:\+?84|0)(?:[\s.-]?\d){8,10}(?!\d)/gu, ' ')
    .replace(/\d{9,}/gu, ' ')
    .replace(/(?:số nhà|so nha|địa chỉ|dia chi|ngõ|ngo|hẻm|hem)\s*:?\s*\d+[^,.;]*/giu, ' ')
    .replace(/(?:liên hệ|lien he|gọi|sđt|sdt|zalo|inbox|email)\s*:?\s*(?=[,.;]|\s*$)/giu, ' ')
}

/** Districts are more precise than the city we publish. */
export function coarsen(text: string): string {
  return text.replace(/(?:(?:khu vực|khu vuc|ở|o|tại|tai)\s+)?(?<!\p{L})(?:quận|quan|q\.?)\s*\d{1,2}(?!\d)/giu, ' ')
}

/** What follows "không dùng", "trừ", "không phải", up to the next clause: rejected keywords. */
export function parseExclusions(text: string): string[] {
  const pattern = /(?<!\p{L})(?:không (?:dùng|lấy|mua|nhận|thích|phải|chơi)|trừ|ngoại trừ|khong (?:dung|lay|mua|nhan|thich|phai|choi)|ngoai tru|tru)\s+([\p{L}\p{N}]+(?:\s+[\p{L}\p{N}]+){0,3})/giu
  const generic = /^(?:nguoi|loai|hang|do|may|xe|cac|nhung) (?=\S)/
  return [...text.matchAll(pattern)].map((match) => fold(match[1]!).replace(/\s+(?:va|hoac|nhung|vi|de|cho|o|tai|gia)(?:\s.*)?$/, '').replace(generic, '').replace(/\s+/g, '_'))
}

export const tidy = (text: string) => text.replace(/\s+/g, ' ').replace(/\s+([,.;])/g, '$1').replace(/([,.;])(?:\s*[,.;])+/g, '$1').replace(/^[\s,.;-]+|[\s,;-]+$/g, '')
