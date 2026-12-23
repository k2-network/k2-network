# k2-network

Dự án phát triển bài toán và hạ tầng **Intent Matching hai chiều tổng quát trong môi trường phi tập trung (P2P Gossip + AI Agent)**, quản lý tài liệu đặc tả bằng `vanguard-spec`.

## Danh mục tài liệu bài toán

- **Bài toán tổng thể:** [Phát biểu bài toán Intent Matching phi tập trung](.vanguard/docs/intent-matching-problem.md)
- **Bản đồ công cụ:** [Bản đồ năng lực 7 nhóm công cụ](.vanguard/docs/tool-capabilities-map.md)
- **Proposal kiến trúc v1:** [IntentSEO + BM25 (SAG2) + Jev Policy Layer](.vanguard/docs/proposal-intentseo-bm25-jev.md)
- **Bài toán con 1 (Khâu A):** [Biểu diễn và chuẩn hóa Intent tại Agent phát](.vanguard/docs/sub-01-intent-representation.md)
- **Bài toán con 2 (Khâu B):** [Đóng gói, định tuyến và Tiết lộ tăng dần trên Mạng Gossip](.vanguard/docs/sub-02-gossip-packaging-routing.md)
- **Bài toán con 3 (Khâu C — Phần 1):** [Thiết kế Phễu từ chối tại Peer nhận](.vanguard/docs/sub-03-rejection-funnel.md)
- **Bài toán con 4 (Khâu C — Phần 2):** [Chấm Lực hút hai chiều và điểm cân bằng tính tin cậy](.vanguard/docs/sub-04-pairwise-attraction.md)
- **Bài toán con 5 (Xuyên suốt):** [Bảo mật, chống tin rác và chống Prompt Injection trong mạng mở](.vanguard/docs/sub-05-security-trust-p2p.md)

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
- `vanguard-check.yml`: chạy `vanguard check` kiểm tra cấu trúc và độ tươi đặc tả.
