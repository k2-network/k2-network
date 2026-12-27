import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Context } from 'cordis'
import { Transmitter } from '@k2-network/core'
import * as rules from '../src/index.ts'

const root = new Context()
await root.use(Transmitter)
await root.use(rules)
const compose = (rawText: string) => root.transmitter.compose({ actorId: 'x', rawText })
const price = async (text: string) => {
  const { constraints: { price: p } } = await compose(text)
  return p && [p.min, p.max]
}

test('Vietnamese price notation', async () => {
  const cases: [string, unknown][] = [
    ['Bán xe 18 triệu', [18e6, 18e6]], ['Bán xe 1tr5', [1.5e6, 1.5e6]], ['Bán xe 1tr250', [1.25e6, 1.25e6]], ['Bán xe 18 triệu rưỡi', [18.5e6, 18.5e6]],
    ['Bán áo 600k', [6e5, 6e5]], ['Bán nhà 2,5 tỷ', [2.5e9, 2.5e9]], ['Bán xe từ 10 đến 12 triệu', [10e6, 12e6]], ['Bán xe 15 củ', [15e6, 15e6]],
    ['Cần xe dưới 2 chục triệu', [null, 20e6]], ['Cần xe 10-12tr', [null, 12e6]], ['can xe tam 15 cu', [null, 15e6]],
    ['Cần mua iPhone 13 cũ', null], ['can mua iphone 13 cu', null], ['Cần mua MacBook Air M2 cũ', null], ['Bán laptop RAM 16GB', null], ['Rủ chạy 5km', null],
  ]
  for (const [text, expected] of cases) assert.deepEqual(await price(text), expected, text)
})

test('roles, with and without diacritics', async () => {
  const cases: [string, string][] = [
    ['Cần mua laptop', 'need'], ['can mua laptop', 'need'], ['Cần bán laptop', 'offer'], ['ban laptop cu', 'offer'], ['Tìm người mua nhà', 'offer'],
    ['Đổi PS5 lấy Xbox', 'exchange'], ['Tìm bạn cùng học Rust', 'resonance'], ['tim nguoi cung luyen thi IELTS', 'resonance'], ['Rủ mua chung cherry', 'resonance'],
    ['Nhận cung cấp bánh ngọt', 'offer'], ['nhan cung cap banh ngot', 'offer'], ['Cần thuê thợ điện', 'need'],
  ]
  for (const [text, role] of cases) assert.equal((await compose(text)).role, role, text)
})

test('greetings are not intents', async () => {
  await assert.rejects(compose('Xin chào cả nhà'), /NON_INTENT/)
})

test('place and time', async () => {
  const { constraints: c } = await compose('Cần gia sư ở quận 7 Sài Gòn tối thứ bảy')
  assert.deepEqual([c.geo, c.time], [{ code: 'VN-HCM-Q7', required: true }, { days: ['sat'], parts: ['evening'] }])
  assert.equal((await compose('Bán áo ở Hà Nội, ship toàn quốc')).constraints.geo?.required, false)
  for (const text of ['Tìm bạn cùng sống tối giản', 'Cần xe tối đa 5 triệu', 'Tôi cần mua xe']) assert.equal((await compose(text)).constraints.time, null, text)
})

test('exclusions become private keywords and statements', async () => {
  const intent = await compose('Tìm laptop code nhẹ nhưng không dùng MacBook')
  assert.deepEqual(intent.kwExclude, ['macbook'])
  assert.ok(!intent.kw.includes('macbook'))
  assert.equal(intent.statements.length, 1)
  assert.deepEqual((await compose('Tìm người giúp việc, không nhận người hút thuốc')).kwExclude, ['hut_thuoc'])
})

test('personal data and the budget of a need never reach the public text', async () => {
  const intent = await compose('Cần mua iPhone 13 cũ dưới 11 triệu, có thể lên 12tr5, ở quận 7 Sài Gòn. Gọi 0901 234 567 hoặc an.nguyen@example.com, zalo.me/abc, stk 1234 5678 90, số nhà 12 Lê Lợi')
  for (const secret of ['11', '12', 'triệu', 'tr5', 'quận 7', '0901', '567', 'example', 'zalo.me', '1234', 'Lê Lợi']) assert.ok(!intent.publicText.includes(secret), `${secret} in: ${intent.publicText}`)
  assert.match(intent.publicText, /iPhone 13 cũ/)
  assert.equal(intent.constraints.price?.max, 11e6)
})
