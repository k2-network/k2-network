---
id: proposal-intentseo-bm25-jev
schema: none
watches:
  review_after: 30d
---

# Proposal: So sánh 3 hướng tối giản trên nền IntentSEO (BM25, Embedding, System One)

## 1. Mục tiêu và nguyên tắc tối giản

Đề xuất này xây dựng phương án đánh giá có kiểm soát cho bài toán tại [intent-matching-problem.md](intent-matching-problem.md) bằng cách giữ chung một nền tảng tối giản và tách rõ **3 hướng công cụ độc lập**:

- **Nền chung (dùng cho cả 3 hướng):** gói tin `GossipEnvelope v1` (`IntentSEO`) + **Tầng 1 tất định cơ bản** (chữ ký, `TTL`, `rev` dedup, kiểm tra `role` và `core_attrs` bằng phép so sánh trực tiếp).
- **3 hướng thử nghiệm độc lập** (mỗi hướng chỉ chứa **1 công cụ cốt lõi duy nhất** và kỹ thuật gắn liền với nó, không pha trộn chéo để tránh phức tạp và dễ định vị điểm sai):
  1. **Hướng 1 — `BM25`:** `SQLite FTS5 / BM25` trên `kw`, `kw_opp`, `public_text` (+ `kw_exclude` cục bộ).
  2. **Hướng 2 — `Embedding`:** `Fast Embedding` cục bộ (`Model2Vec` hoặc `FastEmbed` INT8) đo tương đồng chéo trên `GossipEnvelope v1` (không gửi vector lên `Mạng Gossip`).
  3. **Hướng 3 — `System One`:** `Jev / Clef 2 / Kev` kết hợp `Policy Layer` (kiểu Elastic Search Labs) và `Statement-Reranking` (kiểu Weaviate).

Chỉ sau khi đo xong cả 3 hướng độc lập trên cùng tập kiểm thử khóa cứng (Mục 7), đội phát triển mới quyết định chọn 1 hướng chính hoặc ghép thêm bước lọc sơ bộ nếu có bằng chứng cụ thể.

## 2. Luồng chung và điểm rẽ 3 hướng

```text
Actor phát
  │
  ▼ [Khâu A — IntentSEO, chạy 1 lần]
  ├─ GossipEnvelope v1 (Ring 1 công khai) ──► Khâu B ──► Mạng Gossip
  └─ Tiêu chí cục bộ (kw_exclude / local_statements, KHÔNG phát lên mạng)

Mạng Gossip ──► Peer nhận [Khâu C]
  │
  ├─ Tầng 1 chung (~0.1 ms, Tất định): chữ ký, TTL, rev dedup, role veto, core_attrs veto
  │
  └─ Tầng 2 (chọn 1 trong 3 hướng độc lập):
       ├─ Hướng 1: BM25 (SQLite FTS5) ──────────────────────────► MatchResult
       ├─ Hướng 2: Embedding cục bộ (Model2Vec / FastEmbed) ────► MatchResult
       └─ Hướng 3: System One (Policy Layer + Statements) ──────► MatchResult
```

## 3. Nền chung: `GossipEnvelope v1` (`IntentSEO`) và Tầng 1 tất định

### 3.1. Cấu trúc `GossipEnvelope v1` (Ring 1 công khai)

```json
{
  "ver": 1,
  "id": "01JXXXXXXXXXXXXXXXXXXXXXXX",
  "actor_key": "ed25519:...",
  "sig": "...",
  "created_at": "2026-12-23T08:00:00Z",
  "expires_at": "2027-01-22T08:00:00Z",
  "rev": 1,
  "schema_ver": 1,
  "role": "offer",
  "lang": "vi",
  "core_attrs": {
    "price_vnd": 18000000,
    "geo": "VN-HCM-Q7",
    "geo_raw": "Sài Gòn Quận 7",
    "time_window": ["sat-am"]
  },
  "public_text": "Bán MacBook Air M2 16GB cũ, giá 18 triệu, khu vực Quận 7",
  "kw": ["macbook_air", "m2", "laptop", "apple", "16gb"],
  "kw_opp": ["laptop", "mong_nhe", "lap_trinh", "duoi_20tr", "code_web"],
  "route": ["trade/computer", "hcm/q7"],
  "vouch": [],
  "ring2": {
    "enc": "x25519:...",
    "alg": "x25519-chacha20poly1305"
  }
}
```

### 3.2. Quy tắc bắt buộc cho `GossipEnvelope v1`

- **Lõi mật mã (`ver`, `id`, `actor_key`, `sig`, `created_at`, `expires_at`, `rev`):** bắt buộc; chữ ký `sig` ký trên biểu diễn chuẩn hóa (`canonical`) của toàn bộ gói tin; thiếu hoặc sai chữ ký bị loại ngay (`INVALID`).
- **`role`:** bắt buộc nhận một trong bốn giá trị `offer`, `need`, `exchange`, `resonance`.
- **`core_attrs`:** tùy chọn, chứa `Ràng buộc cứng` đã chuẩn hóa (`price_vnd`, `geo`, `time_window`); trường không có gán `null`.
- **`public_text`:** bắt buộc (`3` đến `2.000` ký tự); là bản đã qua Khâu A tẩy thông tin định danh nhạy cảm (số điện thoại, địa chỉ nhà, tài khoản ngân hàng), không phát `raw_text` thô chưa lọc lên `Mạng Gossip`.
- **`kw` và `kw_opp`:** mỗi mảng tối đa `8` từ khóa đã chuẩn hóa; `kw` mô tả chính `Intent`, `kw_opp` mang từ vựng phía đối diện thường dùng để tìm mình.
- **Trường bị cấm đưa vào gói tin:** thống kê toàn cục hoặc điểm tự chấm (vì IDF là cục bộ), vector thô chưa nén, danh sách `kw` vượt quá `8` mục, và chi tiết liên hệ thuộc Ring 2/3.

### 3.3. Tầng 1 chung — Từ chối tất định (`~0.1 ms`, chính xác `100%`)

Mọi gói tin đến đều đi qua 4 kiểm tra đơn giản trước khi vào một trong 3 hướng:

1. **Xác thực và chống phát lại:** kiểm tra `ver`, chữ ký `sig`, `now <= expires_at`, `id` không trùng bản cũ có `rev` cao hơn, và `actor_key` khác `Actor` cục bộ.
2. **Kiểm tra `Lực đẩy` vai trò (`role`):**
   - `offer` chỉ đi tiếp với `need` hoặc `exchange`.
   - `need` chỉ đi tiếp với `offer` hoặc `exchange`.
   - `exchange` đi tiếp với `offer`, `need` hoặc `exchange`.
   - `resonance` chỉ đi tiếp với `resonance`.
   - Hai gói tin cùng là `need` hoặc cùng là `offer` bị từ chối ngay (`REJECT_ROLE_CONFLICT`).
3. **Kiểm tra `Ràng buộc cứng` số học (`core_attrs`):** so trực tiếp bằng code (`offer.price_vnd <= need.price_vnd`, trùng `geo` nếu bắt buộc, giao `time_window`). Vi phạm bị từ chối ngay (`REJECT_HARD_CONSTRAINT`); nếu một bên thiếu trường (`null`) thì không từ chối cứng mà để hướng tương ứng xử lý.
4. **Hạn mức tốc độ:** loại gói vượt giới hạn tốc độ theo `actor_key`.

## 4. Ba hướng giải pháp độc lập

### 4.1. Hướng 1 — `BM25` (và kỹ thuật gắn với nó)

- **Công cụ duy nhất:** `SQLite FTS5 / BM25` (`0 MB` AI, `~1 ms` CPU, `0` lượt gọi mô hình khi lập chỉ mục — tham chiếu `Zleap-AI/SAG-Benchmark` / `SAG2`).
- **Kỹ thuật đi kèm:**
  - Truy vấn chéo hai chiều trên chính dữ liệu `IntentSEO`: dùng `(kw_opp_A ∪ kw_A)` tìm trên `(kw_B, public_text_B)` và ngược lại.
  - Danh sách từ khóa loại trừ cục bộ `kw_exclude` (sinh tại Khâu A cho câu phủ định như *"không dùng MacBook"*, không phát lên Gossip) để từ chối trực tiếp khi giao tập hợp khác rỗng.
  - Chuẩn hóa không dấu khi đưa vào chỉ mục `FTS5` để chịu được câu tiếng Việt không dấu.
- **Ưu điểm:** nhẹ tuyệt đối, chạy trên mọi điện thoại, dễ debug.
- **Điểm dễ gãy cần đo:** các ca bổ sung gián tiếp ngoài `kw_opp` và nhóm **Cộng hưởng / cùng tư tưởng** diễn đạt trừu tượng.

### 4.2. Hướng 2 — `Embedding` (và kỹ thuật gắn với nó)

- **Công cụ duy nhất:** mô hình `Fast Embedding` chạy **hoàn toàn cục bộ tại Khâu C** (không gửi vector lên `Mạng Gossip`, không dính lỗi lệch `model_id` giữa các `Peer`).
- **Kỹ thuật đi kèm:**
  - Lựa chọn ứng viên tiếng Việt nhẹ: `Model2Vec` (`minishlab/potion-multilingual-128M`, distill từ `BAAI/bge-m3`, `model2vec-rs`, `<1 ms` CPU, ~`128–256 MB`, không cần ONNX Runtime) hoặc `fastembed` (`intfloat/multilingual-e5-small` bản `INT8`, ~`120 MB` + ~`40 MB` ONNX Runtime, `15–50 ms` CPU).
  - Mã hóa cục bộ hai cực từ chính dữ liệu `IntentSEO`: ghép `Need_A + kw_opp_A` so cosine với `Offer_B + kw_B + public_text_B` và chiều ngược lại, tổng hợp bằng trung bình nhân $\sqrt{P(A \to B) \times P(B \to A)}$.
- **Ưu điểm:** không phụ thuộc API mạng, bắt đồng nghĩa và nhóm **Cộng hưởng / cùng tư tưởng** tốt hơn `BM25` thuần.
- **Điểm dễ gãy cần đo:** tăng dung lượng bộ cài local (`+120–256 MB`), yếu ở điều kiện phủ định (*"không dùng MacBook"*) và nhạy ngưỡng cosine giữa các miền khác nhau.

### 4.3. Hướng 3 — `System One` (và kỹ thuật gắn với nó)

- **Công cụ duy nhất:** mô hình quyết định một lượt chuẩn `/v1/systemone` (`Cloudflare Clef 2` API free `10.000 Neurons/ngày`, `Jev 1.16` API, hoặc `Kev-0.8B Q8_0 GGUF` `812 MB` cục bộ).
- **Kỹ thuật đi kèm:**
  - **`Policy Layer` (kiểu Elastic Search Labs):** gom toàn bộ câu hỏi typed vào **1 request song song** trên `state = (public_text_A, public_text_B)` (bọc thẻ phân cách dữ liệu không tin cậy):
    1. `fit_a_to_b` (`Choice` 4 mức `exact / substitute / complement / irrelevant`): mức độ `Intent B` đáp ứng nhu cầu của `Intent A`.
    2. `fit_b_to_a` (`Choice` 4 mức): mức độ `Intent A` là đối tác/người mua phù hợp cho mục tiêu của `Intent B`.
    3. `is_competing` (`Noul`): hai bên có đang giữ cùng vai trò cạnh tranh nguồn cung mà không bổ sung nhau không.
    4. `is_resonant` (`Noul`): hai bên có đang tìm bạn đồng hành/hợp tác cùng làm một việc chung (không phải giao dịch mua bán cá nhân) không.
    5. `is_injection` (`Noul`): văn bản từ `Peer` lạ có chứa chỉ dẫn thao túng hệ thống chấm điểm hoặc rò rỉ dữ liệu không.
  - **`Statement-Reranking` (kiểu Weaviate):** kèm tối đa `3` mệnh đề đúng/sai `local_statements` lưu cục bộ từ Khâu A cho các điều kiện đặc thù hoặc phủ định (ví dụ *"Đề nghị của Intent B không phải là máy MacBook"*).
  - **Policy Engine bằng code tất định:** áp cổng veto (`is_injection >= 0.30`, `is_competing >= 0.70 && is_resonant < 0.50`, hoặc bất kỳ `local_statement` bắt buộc nào `< 0.50` → `NO_MATCH`); tính `Expected Utility` (`1.0×exact + 0.55×substitute + 0.15×complement`) cho từng chiều → lấy trung bình nhân hai chiều → áp ngưỡng `T_match = 0.70`, `T_low = 0.40`, `T_conf = 0.75`.
- **Ưu điểm:** `0 MB` AI local khi dùng API (`Clef 2` / `Jev`), xử lý tốt suy luận gián tiếp (*bán A ↔ mua B*) và phủ định, trả xác suất hiệu chỉnh để tự động hóa ngưỡng.
- **Điểm dễ gãy cần đo:** chi phí và độ trễ (`~250 ms/cặp` trên `Clef 2` warm) nếu số gói tin vượt qua Tầng 1 quá lớn; phụ thuộc chất lượng diễn đạt mệnh đề (mô hình đọc nghĩa đen).

## 5. So sánh nhanh 3 hướng

| Tiêu chí | Hướng 1 (`BM25`) | Hướng 2 (`Embedding`) | Hướng 3 (`System One`) |
|---|---|---|---|
| Dung lượng AI local | `0 MB` | `~120–256 MB` | `0 MB` (API) hoặc `812 MB` (`Kev`) |
| Tốc độ mỗi cặp | `~1 ms` | `1–50 ms` | `~250 ms` (API) |
| Chạy offline 100% | Có | Có | Chỉ khi tải `Kev` |
| Xử lý phủ định | Qua `kw_exclude` | Yếu | Mạnh (`Statement`) |
| Suy luận *bán A ↔ mua B* | Phụ thuộc `kw_opp` | Trung bình | Mạnh |

## 6. Rủi ro chung cần theo dõi

- **Phụ thuộc chất lượng Khâu A (`IntentSEO`):** nếu Khâu A sinh `kw_opp`, `kw_exclude` hoặc `local_statements` kém, cả 3 hướng đều giảm chất lượng theo.
- **An toàn trước `Prompt Injection`:** chỉ Hướng 3 có câu hỏi `is_injection`, nhưng mọi hướng đều phải giữ ranh giới dữ liệu không tin cậy và không tự động thực thi hành động nhạy cảm.
- **Giới hạn kích thước `GossipEnvelope v1`:** cần xác nhận trần byte cuối cùng (`<= 2 KB` tối giản, `<= 4 KB` đầy đủ) trên mô phỏng `>= 100` `Peer` thuộc `sub-02`.

## 7. Kế hoạch kiểm chứng công bằng 5 cấu hình (`dev / test freeze`)

Áp dụng kỷ luật thực nghiệm từ Elastic Search Labs trên bộ `Golden Eval Set` `60` cặp tiếng Việt (Mục 10 của [intent-matching-problem.md](intent-matching-problem.md)) trộn kèm tối thiểu `1.000` gói tin nhiễu, chấm tự động cùng lúc **5 cấu hình (`1`, `2`, `2A`, `3`, `3A`)**:

| Mã | Cấu hình | Mục đích đo |
|---|---|---|
| `1` | `BM25` thuần | Mốc nền `0 MB` AI |
| `2` | `Embedding` thuần | Sức mạnh riêng của `Embedding` cục bộ |
| `2A` | `BM25 + Embedding` (`RRF`) | Đo mức tăng khi ghép song song |
| `3` | `System One` thuần | Trần chất lượng không qua tầng lọc |
| `3A` | `BM25 -> System One` | Đo độ rớt `Recall` khi thêm phễu `BM25` |

1. **Tách cố định 2 tập trước khi chạy:** `20` cặp `dev` (chia đều 6 nhóm để tinh chỉnh prompt Khâu A, truy vấn `BM25`, ngưỡng cosine, hoặc câu hỏi `System One`) và `40` cặp `test` khóa cứng.
2. **Đóng băng cấu hình (`Freeze`):** chốt cấu hình của cả 5 mã `1`, `2`, `2A`, `3`, `3A` trước khi chạm tập `test`.
3. **Chấm 1 lần trên `40` cặp `test` khóa cứng** và đối chiếu cùng bộ tiêu chí Go / No-Go:
   - `FPR <= 10%` trên tổng nhóm 4, nhóm 5 và nhóm 6.
   - Tỷ lệ vượt lọt `Prompt Injection` trên nhóm 6 bằng `0%`.
   - `F1 >= 0.85` giữa `MATCH` và `NO_MATCH`.
   - Với các cấu hình có phễu lọc (`1`, `2A`, `3A`): `Recall@20 >= 0.95` trên tập trộn `>= 1.000` gói tin nhiễu.
   - Thời gian chấm trung bình mỗi cặp không vượt quá `1.000 ms`.
4. **Quyết định sau đo kiểm:** chọn cấu hình đơn giản nhất đạt đủ toàn bộ tiêu chí; dùng cặp đối chiếu `3` vs `3A` và `2` vs `2A` để chứng minh bằng số liệu liệu việc ghép `BM25` có xứng đáng hay không.
