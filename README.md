# k2-network

Dự án phát triển bài toán và hạ tầng **Intent Matching hai chiều tổng quát trong môi trường phi tập trung (P2P Gossip + AI Agent)**, quản lý tài liệu đặc tả bằng `vanguard-spec`.

## Danh mục tài liệu bài toán

- **Bài toán tổng thể:** [Phát biểu bài toán Intent Matching phi tập trung](.vanguard/docs/intent-matching-problem.md)
- **Bản đồ công cụ:** [Bản đồ năng lực 7 nhóm công cụ](.vanguard/docs/tool-capabilities-map.md)
- **Proposal kiến trúc v1:** [IntentSEO + BM25 (SAG2) + Jev Policy Layer](.vanguard/docs/proposal-intentseo-bm25-jev.md)
- **Kiến trúc plugin:** [Đài phát, đài thu và các điểm mở rộng](.vanguard/docs/plugin-architecture.md)
- **Kế hoạch đánh giá:** [Sinh dữ liệu kiểm thử và chạy đo 5 cấu hình](.vanguard/docs/evaluation-plan.md)
- **Bài toán con 1 (Khâu A):** [Biểu diễn và chuẩn hóa Intent tại Agent phát](.vanguard/docs/sub-01-intent-representation.md)
- **Bài toán con 2 (Khâu B):** [Đóng gói, định tuyến và Tiết lộ tăng dần trên Mạng Gossip](.vanguard/docs/sub-02-gossip-packaging-routing.md)
- **Bài toán con 3 (Khâu C — Phần 1):** [Thiết kế Phễu từ chối tại Peer nhận](.vanguard/docs/sub-03-rejection-funnel.md)
- **Bài toán con 4 (Khâu C — Phần 2):** [Chấm Lực hút hai chiều và điểm cân bằng tính tin cậy](.vanguard/docs/sub-04-pairwise-attraction.md)
- **Bài toán con 5 (Xuyên suốt):** [Bảo mật, chống tin rác và chống Prompt Injection trong mạng mở](.vanguard/docs/sub-05-security-trust-p2p.md)

## Các gói TypeScript

Mọi mảnh ghép là một plugin [Cordis](https://github.com/cordiverse/cordis): gỡ plugin thì mọi thứ nó đăng ký biến mất theo.

| Gói | Vai trò |
|---|---|
| `@k2-network/protocol` | Hợp đồng dữ liệu, chữ ký, quy tắc phân quyết |
| `@k2-network/core` | Dịch vụ `transmitter` (đài phát) và `receiver` (đài thu) |
| `@k2-network/loader` | Dựng đài từ một tệp cấu hình plugin |
| `@k2-network/plugin-gates` | Veto tất định: vai trò, giá, nơi chốn, thời gian, hạn mức |
| `@k2-network/plugin-encoder-rules` | Bộ mã hóa tiếng Việt theo quy tắc, tẩy thông tin cá nhân |
| `@k2-network/plugin-enricher` | Sinh từ khóa bằng mô hình ngôn ngữ |
| `@k2-network/plugin-bm25`, `plugin-embedding`, `plugin-systemone` | Ba hướng so khớp |
| `@k2-network/plugin-workers-ai` | Nhà cung cấp Cloudflare Workers AI |
| `@k2-network/eval` | Bộ chuẩn, bộ sinh dữ liệu, chỉ số và lệnh `k2-eval` |

```bash
npm ci
npm run build
npm test
```

Chạy đo cần `CLOUDFLARE_ACCOUNT_ID` và `CLOUDFLARE_API_TOKEN` trong tệp `.env` (đã nằm trong `.gitignore`):

```bash
node --env-file=.env packages/eval/dist/cli.js run 3A --suite dev
```

## Thiết lập Git Hooks và Gitleaks (chạy 1 lần sau khi clone)

Kích hoạt hook tại chỗ (fail-closed):

```bash
git config core.hooksPath .githooks
```

Các hook được bật:
- **`.githooks/pre-commit`:** chạy `gitleaks protect --staged -c .gitleaks.toml` (chặn bí mật & IP), chạy `vanguard check` khi sửa `.vanguard/`, tách riêng commit tài liệu (`*.md`, `.vanguard/vanguard.lock`) với commit code/cấu hình, và giới hạn tối đa 1 tài liệu `.vanguard/docs/` mỗi commit.
- **`.githooks/commit-msg`:** kiểm tra định dạng `<type>(<scope>)?: <lowercase subject>` (≤ 72 ký tự, bắt buộc có body cho `spec`, `feat`, `break:` hoặc commit ≥ 3 tệp).

## Quy trình làm việc với Vanguard và CI

Kiểm tra cấu trúc và độ tươi của toàn bộ tài liệu đặc tả:

```bash
vanguard check
```

Sau khi đọc lại và xác nhận từng tài liệu đã commit (chỉ người thực hiện):

```bash
vanguard observe <doc-id>
```

GitHub Actions chạy tự động trên mọi PR và push vào `main`:
- `gitleaks.yml`: quét toàn bộ lịch sử bằng `ghcr.io/gitleaks/gitleaks` với `.gitleaks.toml`.
- `commit-lint.yml`: kiểm tra toàn bộ commit trong dải bằng `scripts/commitlint.py`.
- `packages.yml`: biên dịch và chạy kiểm thử các gói TypeScript.
- `vanguard-check.yml`: chạy `vanguard check` kiểm tra cấu trúc và độ tươi đặc tả.
