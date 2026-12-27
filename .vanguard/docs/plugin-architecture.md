---
id: plugin-architecture
schema: module-contract
watches:
  paths:
    - "packages/*/src/**/*.ts"
  review_after: 60d
bindings:
  - package-tests
---

# Kiến trúc plugin — Đài phát, đài thu và các điểm mở rộng

Tài liệu này là hợp đồng cho người viết plugin và cho `Agent` tự tinh chỉnh việc so khớp của chủ mình. Bối cảnh bài toán nằm tại [intent-matching-problem.md](intent-matching-problem.md); lựa chọn thuật toán nằm tại [proposal-intentseo-bm25-jev.md](proposal-intentseo-bm25-jev.md).

Mỗi `Actor` có một **đài phát** (`transmitter`, Khâu A và B) và một **đài thu** (`receiver`, Khâu C). Hai đài chỉ giữ trạng thái và luật an toàn; mọi cách mã hóa, lọc, truy hồi và chấm điểm là plugin [Cordis](https://github.com/cordiverse/cordis). Tinh chỉnh đài thu nghĩa là thêm, bớt hoặc cấu hình plugin, không sửa lõi.

```text
rawText ─► encoder 1..n ─► LocalIntent ─► publish ─► GossipEnvelope ─► mạng
mạng ─► packetGate ─► chữ ký, hạn, rev ─► hộp thư
hộp thư ─► pairGate ─► retriever 1..n (RRF, K <= 20) ─► judge 1..n ─► policy ─► MatchResult
```

## Interface

- `ctx.transmitter.encoder()` thêm một bước Khâu A; các bước chạy theo `order` tăng dần, bước sau nhận kết quả bước trước [packages/core/src/transmitter.ts:Encoder].
- `ctx.receiver.packetGate()` chặn gói tin trước khi kiểm chữ ký, dành cho kiểm tra rất rẻ như hạn mức tốc độ [packages/core/src/receiver.ts:PacketGate].
- `ctx.receiver.pairGate()` veto tất định trên một cặp; trả lý do hoặc `null` [packages/core/src/receiver.ts:PairGate].
- `ctx.receiver.retriever()` xếp hạng gói tin cho một `Intent` cục bộ; nhiều bộ truy hồi được gộp bằng `RRF` [packages/core/src/receiver.ts:Retriever].
- `ctx.receiver.judge()` ước lượng hai chiều và `confidence` của một cặp [packages/core/src/receiver.ts:Judge].
- `ctx.receiver.policy()` thay cách gộp bằng chứng mặc định; chỉ một policy được hoạt động [packages/core/src/receiver.ts:Policy].
- `ctx.receiver.events` phát `accept`, `reject`, `result` để plugin quan sát mà không can thiệp [packages/core/src/receiver.ts:ReceiverEvents].
- `ctx.receiver.describe()` liệt kê những gì đang cắm, để `Agent` đọc trước khi tinh chỉnh [packages/core/src/receiver.ts:Receiver.describe].
- `embedder`, `systemOne`, `textModel` là dịch vụ mô hình; đổi nhà cung cấp không phải sửa plugin so khớp [packages/core/src/providers.ts:Embedder, packages/core/src/providers.ts:SystemOne, packages/core/src/providers.ts:TextModel].
- `createK2()` dựng hai đài từ `{ receiver, plugins }`; tiền tố `~` trước tên plugin là tắt [packages/loader/src/index.ts:createK2].
- Tên `foo` được tìm ở `@k2-network/plugin-foo` rồi `k2-network-plugin-foo`; `@me/foo` ở `@me/k2-network-plugin-foo`; đường dẫn bắt đầu bằng `.` là tệp cục bộ [packages/loader/src/index.ts:pluginModules].

## Invariants

- Không plugin nào tắt được kiểm tra chữ ký, cấu trúc, kích thước và thời hạn của gói tin [packages/core/src/receiver.ts:Receiver.receive, packages/protocol/src/envelope.ts:checkEnvelope].
- Bản `rev` mới của một `Intent` phải ký bằng đúng khóa của bản cũ, nếu không bị loại với `KEY_MISMATCH` [packages/core/src/receiver.ts:Receiver.admit].
- Veto là cuối cùng: policy chỉ được gọi khi không cổng hay bộ chấm nào veto [packages/core/src/receiver.ts:Receiver.weigh].
- Hỏng thì đóng: thiếu bộ chấm, quá hạn, lỗi mạng hoặc điểm không hữu hạn đều thành lỗi `K2Error`, không bao giờ thành `MATCH` [packages/core/src/errors.ts:K2Error, packages/core/src/receiver.ts:Receiver.evaluate].
- `Tập ứng viên` không vượt quá `20`, dù cấu hình hay plugin nào được dùng [packages/core/src/receiver.ts:Receiver.candidates].
- Ngân sách của `need`, vị trí dưới cấp tỉnh/thành, `rawText`, `actorId`, `kwExclude` và `statements` không có trong gói công khai [packages/protocol/src/envelope.ts:toEnvelope].
- Mỗi `Intent` có khóa ký riêng, nên hai `Intent` của một `Actor` không liên kết được qua khóa [packages/protocol/src/envelope.ts:generateIntentKey].
- Mọi đăng ký gắn với context của plugin gọi nó và tự gỡ khi plugin bị gỡ [packages/core/src/registry.ts:Registry.register].
- Hai plugin không được đăng ký trùng tên trong cùng một điểm mở rộng [packages/core/src/registry.ts:Registry.register].

## Side effects

- Lõi không ghi đĩa và không mở kết nối; hộp thư nằm trong bộ nhớ và bị giới hạn bởi `inboxSize` [packages/core/src/receiver.ts:ReceiverConfig].
- Khóa ký của `Intent` chỉ nằm trong bộ nhớ của đài phát; khởi động lại là mất khả năng phát bản `rev` mới [packages/core/src/transmitter.ts:Transmitter.publish].
- `plugin-workers-ai` gửi văn bản tới Cloudflare và đọc bí mật từ biến môi trường, không từ tệp cấu hình [packages/plugin-workers-ai/src/index.ts:createClient].
- `plugin-enricher` gửi `publicText` đã tẩy thông tin cá nhân, không gửi `rawText` [packages/plugin-enricher/src/index.ts:apply].
- `plugin-systemone` gửi `publicText` của hai bên cùng `statements` cục bộ tới nhà cung cấp `systemOne` đang cắm [packages/plugin-systemone/src/index.ts:apply].

## Verification

`vanguard check --run-bindings` chạy toàn bộ kiểm thử đơn vị. Mỗi bất biến ở trên có ca kiểm thử trong `packages/core/test`, `packages/protocol/test` hoặc `packages/loader/test`. Chất lượng so khớp được đo riêng theo [evaluation-plan.md](evaluation-plan.md).

### Viết một plugin riêng

Ví dụ: chủ đài chỉ muốn nhận tin có nhắc tới bảo hành. Đây là một tệp cục bộ, không cần xuất bản:

```js
// my-warranty.mjs
export const name = 'my-warranty'
export const inject = ['receiver']

export function apply(ctx, config) {
  ctx.receiver.pairGate({
    name,
    check: (local, remote) =>
      local.role === 'need' && !remote.public_text.toLowerCase().includes(config.word) ? 'MY_WARRANTY' : null,
  })
}
```

```json
{ "plugins": { "gates": {}, "bm25": {}, "./my-warranty.mjs": { "word": "bảo hành" } } }
```

### Quy trình để Agent tinh chỉnh đài thu

1. Đọc `describe()` và chạy `k2-eval run <config> --suite dev --json` để lấy mốc.
2. Sao chép cấu hình, thêm hoặc chỉnh **một** plugin, rồi đo lại đúng bộ đó.
3. Chỉ giữ thay đổi khi `F1` không giảm và `FPR`, `injectionLeak` không tăng ở cả ba bộ `dev`, `mutations`, `attacks`.
4. Không chạy bộ `test` để tinh chỉnh.

Plugin chạy với toàn quyền của tiến trình `Agent`; Cordis tách vòng đời chứ không cách ly bảo mật. `Agent` phải hỏi `Actor` trước khi cài plugin do người khác viết.
