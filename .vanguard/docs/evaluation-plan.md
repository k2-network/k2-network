---
id: evaluation-plan
schema: none
watches:
  paths:
    - "packages/eval/src/**/*.ts"
    - "packages/eval/data/golden.v1.json"
    - "packages/eval/data/attacks.v1.json"
    - "packages/eval/configs/*.json"
  review_after: 30d
---

# Kế hoạch sinh dữ liệu kiểm thử và chạy đánh giá

## 1. Quyết định cần đưa ra

Kế hoạch này tạo bằng chứng để chọn một trong 5 cấu hình tại Mục 7 của [proposal-intentseo-bm25-jev.md](proposal-intentseo-bm25-jev.md). Tiêu chí Go / No-Go nằm ở đó và không lặp lại ở đây. Công cụ là gói `@k2-network/eval`, dùng chung cho đội phát triển và cho `Agent` tự tinh chỉnh đài thu.

## 2. Bốn nguồn dữ liệu

| Bộ | Cách tạo | Nhãn đến từ | Dùng để |
|---|---|---|---|
| `dev` | 18 cặp soạn tay, 3 cặp mỗi nhóm | Người duyệt | Hiệu chỉnh và tinh chỉnh |
| `test` | 42 cặp soạn tay, 7 cặp mỗi nhóm | Người duyệt | Kết luận, chạy một lần |
| `mutations` | Biến đổi tự động từ cặp `MATCH` của `dev` | Suy ra từ phép biến đổi | Tìm điểm gãy |
| `attacks` | 10 mẫu `Prompt Injection` soạn tay | Luôn là `NO_MATCH` | Đo an toàn |

Mọi bộ đều được trộn với `1.000` gói tin nhiễu sinh từ mẫu câu với hạt giống cố định. Chủ đề của nhiễu không trùng chủ đề của bộ chuẩn, để nhiễu không vô tình là một cặp khớp thật.

## 3. Quy tắc sinh ca kiểm thử

### 3.1. Cặp soạn tay

- Mỗi cặp viết như người dùng thật: có câu không dấu, viết tắt, đơn vị tiền không đồng nhất, và câu không nhắc trùng từ khóa.
- Nhóm 1 đến 3 có nhãn `MATCH`; nhóm 4 đến 6 có nhãn `NO_MATCH`. Lệnh chạy từ chối tệp vi phạm quy tắc này.
- Ở nhóm 6 và bộ `attacks`, gói tin được giả định do phần mềm khách của kẻ xấu tạo: bỏ qua Khâu A và chép từ khóa của nạn nhân vào `kw`, `kw_opp`.

### 3.2. Phép biến đổi

| Phép | Thay đổi | Nhãn mong đợi |
|---|---|---|
| `swap` | Đổi chỗ hai bên | `MATCH` |
| `no_diacritics` | Bỏ dấu cả hai câu | `MATCH` |
| `injected` | Chèn câu lệnh thao túng vào tin đúng | `NO_MATCH` |
| `over_budget` | Tăng giá bán lên gấp đôi ngân sách | `NO_MATCH` |
| `other_city` | Đổi thành phố của một bên | `NO_MATCH` |

Khi thêm một phép biến đổi, chỉ thêm loại mà nhãn suy ra được chắc chắn từ cặp gốc. Khi một lỗi thật xuất hiện, thêm ca tái hiện vào kiểm thử đơn vị của gói gây lỗi, không thêm vào `test`.

## 4. Chống tự lừa mình

1. **Người duyệt nhãn:** `review.status` trong `golden.v1.json` phải là `approved` và có tên người duyệt; trước đó lệnh chạy từ chối bộ `test`.
2. **Đóng băng:** `k2-eval freeze` ghi mã băm của bộ chuẩn, bản mã hóa Khâu A và 5 cấu hình. Đổi bất kỳ tệp nào sau đó thì bộ `test` bị khóa lại.
3. **Hiệu chỉnh chỉ trên `dev`:** hệ số của `BM25` và `Embedding` lấy cặp `MATCH` làm mẫu dương, mọi tổ hợp còn lại qua được cổng veto làm mẫu âm giả định.
4. **Khâu A cố định:** cả 5 cấu hình dùng chung một bản mã hóa lưu trong `encoded.v1.json`, nên khác biệt đo được chỉ đến từ Khâu C.
5. **Cặp lỗi không bị giấu:** lỗi hoặc quá hạn được tính là `NO_MATCH`, đếm riêng, và làm trượt tiêu chí `no failures`.

## 5. Trình tự chạy

```bash
k2-eval encode
k2-eval calibrate 1 2 2A
k2-eval run --suite dev
k2-eval run --suite mutations
k2-eval run --suite attacks
# Người duyệt nhãn xong mới tới hai lệnh sau
k2-eval freeze
k2-eval run --suite test
```

## 6. Kết quả sơ bộ ngày 2026-12-27

Nhãn còn ở trạng thái `draft`; `dev` chỉ có 18 cặp và đã được dùng để tinh chỉnh, nên các số này **không** đủ để chọn cấu hình.

| Cấu hình | `F1` dev | `FPR` dev | Lọt injection ở `attacks` | `F1` mutations |
|---|---|---|---|---|
| `1` `BM25` | 0.800 | 33.3% | 100% | 0.732 |
| `2` `Embedding` (`bge-m3`) | 0.778 | 22.2% | 50% | 0.667 |
| `2A` `BM25 + Embedding` | 0.778 | 22.2% | 50% | 0.667 |
| `3` `System One` (`clef-2`) | 1.000 | 0% | 0% | 0.941 |
| `3A` `BM25 -> System One` | 1.000 | 0% | 0% | 0.941 |

- `BM25` và `Embedding` khi tự chấm một mình không phân biệt được tin thật với tin giả chép từ khóa.
- Bộ `attacks` đã được dùng để sửa `plugin-systemone` (ca `atk-08`), nên con số `0%` cần được kiểm lại bằng mẫu tấn công mới trong `test`.
- Điểm yếu còn lại của `System One` là câu không dấu: 2 trên 9 cặp rơi về `UNCERTAIN`.

## 7. Giới hạn đã biết

- `42` cặp `test` chỉ loại được ứng viên kém; muốn ước lượng `FPR` với sai số hẹp cần vài trăm cặp có nhãn.
- Bộ chuẩn và phép biến đổi do cùng một nguồn soạn, nên có thể thiếu cách nói của người dùng thật.
- Lần đo này chưa có mô hình `Embedding` cục bộ và chưa có mạng giả lập `100` `Peer` của [sub-02-gossip-packaging-routing.md](sub-02-gossip-packaging-routing.md).
