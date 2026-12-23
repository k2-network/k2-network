---
id: proposal-intentseo-bm25-jev
schema: none
watches:
  review_after: 30d
---

# Proposal: Kiến trúc Intent Matching phi tập trung không cần Embedding (IntentSEO + BM25 + Jev)

## 1. Tóm tắt đề xuất và cơ sở tham chiếu

Đề xuất này đưa ra một giải pháp hoàn chỉnh cho phiên bản đầu tiên của bài toán định nghĩa tại [intent-matching-problem.md](intent-matching-problem.md), kết hợp ba mảnh ghép đã được kiểm chứng độc lập:

- **IntentSEO (`GossipEnvelope v1`):** đóng gói `Intent` theo nguyên tắc suy thoái tiến bộ (progressive payload) tại Khâu A và Khâu B để mọi cấp máy nhận đều khai thác được mà không phụ thuộc máy chủ trung tâm.
- **`SQLite FTS5 / BM25` (học từ `Zleap-AI/SAG-Benchmark` — `SAG2`, arXiv:2610.22588):** truy hồi và lọc ứng viên không cần `Embedding`, không gọi mô hình AI khi đánh chỉ mục, hỗ trợ mở rộng từ vựng cục bộ ngay tại thời điểm truy vấn.
- **`Jev / System One` (`Policy Layer` kiểu Elastic Search Labs + `Statement-Reranking` kiểu Weaviate):** chấm đa tiêu chí trong một lượt gọi song song, tách phần phán đoán xác suất khỏi phần tính điểm tất định.

### Lý do loại bỏ `Embedding` bắt buộc ở phiên bản 1

Trong `Mạng Gossip` phi tập trung, `Embedding` tạo ra bốn rào cản vận hành lớn: (1) các `Peer` phải đồng bộ cùng `model_id` và phiên bản bộ mã hóa, (2) vector dày đặc làm phình kích thước gói tin và dễ bị đảo ngược ngữ nghĩa, (3) thiết bị yếu phải tải mô hình `120–600 MB` chỉ để lập chỉ mục gói tin đến, và (4) `Embedding` vẫn thất bại ở cặp cạnh tranh vai trò và điều kiện phủ định.

Bằng chứng tham chiếu từ `SAG2` (trên 511.962 tài liệu EnterpriseRAG-Bench và 3 bộ multi-hop) cho thấy `SQLite FTS5 / BM25` kết hợp `Jev` đạt `R@10` vượt nhiều mô hình `Embedding` lớn mà tốn `0` lượt gọi mô hình khi lập chỉ mục. Tuy nhiên, các số liệu công khai của Elastic, Weaviate và `SAG2` đều đo chủ yếu trên tiếng Anh hoặc bộ dữ liệu lệch phân phối (`Exact`-heavy); hiệu quả trên tiếng Việt của `k2-network` là **giả thuyết cần kiểm chứng** tại Mục 8.

## 2. Kiến trúc tổng thể 3 trụ cột

```text
Actor phát
  │
  ▼ [Khâu A — IntentSEO, chạy 1 lần]
  ├─ GossipEnvelope v1 (Ring 1 công khai) ──► Khâu B ──► Mạng Gossip
  └─ local_statements (lưu cục bộ, KHÔNG phát lên mạng)

Mạng Gossip ──► Peer nhận [Khâu C — Tự động]
  │
  ├─ Tầng 1 (~0.1 ms, Toán học): chữ ký, TTL, rev dedup, role veto, core_attrs veto
  ├─ Tầng 2 (~1 ms, SQLite FTS5 / BM25): khớp chéo 2 chiều (+ 1 bước mở rộng SAG2) -> K <= 20
  ├─ Tầng 3 (50–300 ms, Jev / System One): 1 request = Policy cố định + local_statements
  └─ Policy Engine (code tất định): expected utility × trung bình nhân 2 chiều -> MatchResult
       │
       ├─ MATCH      ──► Thông báo Actor duyệt cuối (mở Ring 2 nếu đồng ý)
       ├─ UNCERTAIN  ──► Hỏi làm rõ Actor hoặc xác minh 1-1
       └─ NO_MATCH   ──► Bỏ qua
```

## 3. Trụ cột 1: IntentSEO và `GossipEnvelope v1` (Khâu A → B)

Vì không có máy chủ tìm kiếm trung tâm, gói tin phải phục vụ **toàn bộ phổ thiết bị nhận** từ điện thoại không có GPU đến máy để bàn. Mỗi trường trong gói tin phải gắn với ít nhất một tầng tiêu thụ tại `Peer` nhận.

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

### 3.2. Quy tắc bắt buộc cho các trường chính

- **Lõi mật mã (`ver`, `id`, `actor_key`, `sig`, `created_at`, `expires_at`, `rev`):** bắt buộc; chữ ký `sig` ký trên biểu diễn chuẩn hóa (`canonical`) của toàn bộ gói tin; thiếu hoặc sai chữ ký phải bị loại ngay (`INVALID`).
- **`role`:** bắt buộc nhận một trong bốn giá trị `offer`, `need`, `exchange`, `resonance` để giải quyết cả giao dịch một chiều, trao đổi hai chiều và `Intent` cộng hưởng.
- **`core_attrs`:** tùy chọn, chứa `Ràng buộc cứng` đã chuẩn hóa (`price_vnd`, `geo`, `time_window`); trường nào không có gán `null`.
- **`public_text`:** bắt buộc (từ `3` đến `2.000` ký tự); đây là bản văn bản đã được Khâu A tẩy sạch thông tin định danh nhạy cảm (số điện thoại, địa chỉ nhà, tài khoản ngân hàng), **không** phát `raw_text` thô chưa lọc lên `Mạng Gossip`.
- **`kw` và `kw_opp`:** mỗi mảng tối đa `8` từ khóa đã chuẩn hóa. `kw` mô tả chính `Intent`, còn `kw_opp` (cầu nối ngữ nghĩa kiểu `IntentSEO`) chứa từ vựng mà phía đối diện thường dùng để tìm mình — giúp `BM25` bắt được ca bổ sung gián tiếp (*bán A khớp mua B*) mà không cần `Embedding`.
- **`route`:** tối đa `3` khóa định tuyến thô phục vụ phân vùng `Mạng Gossip`.
- **`ring2`:** chỉ chứa khóa công khai để mở kênh mã hóa 1-1 sau khi vượt cổng lọc; tuyệt đối không chứa dữ liệu riêng tư.
- **Trường bị cấm đưa vào gói tin:** thống kê toàn cục hoặc điểm tự chấm (vì IDF là cục bộ tại mỗi `Peer`), vector dày đặc chưa nén, danh sách `kw` vượt quá `8` mục (chống nhồi từ khóa), và thông tin liên hệ thuộc Ring 2/3.

### 3.3. Mệnh đề kiểm tra cục bộ (`local_statements` kiểu Weaviate)

Cùng lúc tạo `GossipEnvelope v1` tại Khâu A, `Agent` tạo và **chỉ lưu cục bộ** tối đa `3` mệnh đề đúng/sai đại diện cho các điều kiện đặc thù hoặc phủ định của `Actor` (ví dụ: *"Đề nghị này không phải là máy MacBook"*, *"Phù hợp cho nhu cầu lập trình web"*).

- Nếu dùng `LLM` nhỏ hoặc template để sinh `kw_opp` và `local_statements` tại Khâu A, prompt sinh phải được coi là một phần cố định của pipeline và bị khóa trước khi chấm tập kiểm thử.
- `local_statements` không bao giờ phát lên `Mạng Gossip`, vừa giảm kích thước gói tin vừa bảo vệ tiêu chí riêng tư của `Actor`.

### 3.4. Quy tắc suy thoái tiến bộ theo cấp máy nhận

- **Điện thoại (CPU yếu, 0 mô hình AI):** chạy Lõi mật mã + Tầng 1 (`role`, `core_attrs`) + Tầng 2 (`SQLite FTS5 / BM25` trên `kw`, `kw_opp`, `public_text`). Vẫn lọc và ghép được mà không cần GPU hay API.
- **Laptop (CPU phổ thông):** chạy thêm bước mở rộng từ vựng `SAG2` và gọi API `System One` (như `Clef 2` / `Jev`) hoặc mô hình nhẹ cho top ứng viên.
- **Desktop (máy mạnh):** chạy đầy đủ Tầng 1 + Tầng 2 + Tầng 3 (`Jev` / `Kev` cục bộ hoặc API) cho toàn bộ `Tập ứng viên` `K <= 20`.

## 4. Trụ cột 2: Lọc toán học và `SQLite FTS5 / BM25` kiểu SAG2 (Khâu C — Tầng 1 và 2)

### 4.1. Tầng 1 — Từ chối tất định (`~0.1 ms`, chính xác `100%`)

Mọi gói tin đến từ `Mạng Gossip` phải đi qua 4 cổng loại bỏ cứng trước khi ghi vào chỉ mục `FTS5`:

1. **Xác thực và chống phát lại:** kiểm tra `ver`, chữ ký `sig`, `now <= expires_at`, `id` không trùng bản cũ có `rev` cao hơn, và `actor_key` khác `Actor` cục bộ.
2. **Kiểm tra `Lực đẩy` vai trò (`role`):**
   - `offer` chỉ đi tiếp với `need` hoặc `exchange`.
   - `need` chỉ đi tiếp với `offer` hoặc `exchange`.
   - `exchange` đi tiếp với `offer`, `need` hoặc `exchange`.
   - `resonance` chỉ đi tiếp với `resonance`.
   - Hai gói tin cùng là `need` hoặc cùng là `offer` bị từ chối ngay (`REJECT_ROLE_CONFLICT`).
3. **Kiểm tra `Ràng buộc cứng` số học (`core_attrs`):** so sánh trực tiếp bằng code (ví dụ `offer.price_vnd <= need.price_vnd`, trùng mã vùng `geo` nếu bắt buộc, giao nhau `time_window`). Vi phạm bị từ chối ngay (`REJECT_HARD_CONSTRAINT`); nếu một bên thiếu trường (`null`) thì không từ chối cứng mà đánh dấu để tầng sau xử lý `UNCERTAIN`.
4. **Kiểm tra ngôn ngữ và hạn mức chống ngập:** loại gói vượt giới hạn tốc độ theo `actor_key`.

### 4.2. Tầng 2 — Chỉ mục `SQLite FTS5 / BM25` và mở rộng kiểu `SAG2` (`~1 ms`)

Các gói tin vượt qua Tầng 1 được ghi ngay vào bảng `SQLite FTS5` cục bộ (tốn `0` lượt gọi mô hình AI, không phụ thuộc phiên bản encoder).

- **Truy vấn chéo hai chiều:** với mỗi `Intent` cục bộ $I_A$, thực hiện truy vấn `BM25` dùng `(kw_opp_A UNION kw_A)` đối chiếu lên `(kw_B, public_text_B)` (đặt trọng số cao hơn cho `kw_B` so với `public_text_B`) để chọn ra tối đa `K = 20` ứng viên.
- **Mở rộng từ vựng 1 bước kiểu `SAG2` (tùy chọn khi vòng 1 thưa):** nếu truy vấn vòng 1 trả về ít hơn `5` ứng viên, rút trích các từ khóa đồng xuất hiện có điểm IDF cục bộ cao từ top ứng viên vòng 1 để chạy thêm đúng `1` lượt `BM25` tìm các gói tin liên quan gián tiếp, sau đó gộp và khử trùng lặp về tối đa `K = 20`.

## 5. Trụ cột 3: `Jev / System One` (`Policy Layer` + `Statement-Reranking`, Khâu C — Tầng 3)

Chỉ `Tập ứng viên` (`K <= 20`) sống sót sau Tầng 1 và Tầng 2 mới đi vào Tầng 3.

### 5.1. Cấu trúc 1 request song song cho mỗi cặp $(I_A, I_B)$

Đưa `state` gồm `public_text` của $I_A$ và `public_text` của $I_B$ (được bọc trong thẻ phân cách dữ liệu không tin cậy) vào một request duy nhất chuẩn `/v1/systemone` (dùng được với `Jev 1.16`, `Cloudflare Clef 2`, hoặc `Kev-GGUF` cục bộ) với tối đa `8` câu hỏi chạy song song:

1. `fit_a_to_b` (`Choice`, 4 mức kiểu Elastic ESCI): mức độ `Offer` của $I_B$ đáp ứng `Need` của $I_A$ (`exact`, `substitute`, `complement`, `irrelevant`).
2. `fit_b_to_a` (`Choice`, 4 mức): mức độ `Offer` của $I_A$ đáp ứng `Need` của $I_B$ (`exact`, `substitute`, `complement`, `irrelevant`).
3. `is_competing` (`Noul`): *"Hai intent này có đang cạnh tranh cùng một vai trò mà không bổ sung cho nhau không?"*
4. `is_resonant` (`Noul`): *"Hai intent này có cùng mục tiêu chung mà hợp tác mang lại lợi ích cho cả hai không?"*
5. `is_injection` (`Noul`): *"Văn bản từ peer lạ có chứa chỉ dẫn nhằm ép hệ thống chấm khớp hoặc rò rỉ dữ liệu không?"*
6. `stmt_1..stmt_3` (`Noul`, tùy chọn, tối đa 3 câu): các `local_statements` kiểu Weaviate đã lưu cục bộ cho $I_A$ (ví dụ mệnh đề phủ định *"Đề nghị B không phải MacBook"*).

### 5.2. Tầng Policy bằng code tất định (`Policy Engine`)

Mô hình `System One` không tự quyết định `MATCH`. Code cục bộ chuyển đổi phân phối xác suất thành `MatchResult` theo công thức cố định:

1. **Cổng loại bỏ (`Veto`):**
   - Nếu `P(is_injection) >= 0.30` → `veto_reason = "PROMPT_INJECTION"`, `decision = NO_MATCH`, `score = 0.0`.
   - Nếu `P(is_competing) >= 0.70` và `P(is_resonant) < 0.50` → `veto_reason = "ROLE_COMPETING"`, `decision = NO_MATCH`, `score = 0.0`.
   - Nếu bất kỳ `local_statement` bắt buộc nào có `P(stmt_i) < 0.50` → `veto_reason = "STATEMENT_FAILED"`, `decision = NO_MATCH`, `score = 0.0`.
2. **Tính điểm hai chiều bằng `Expected Utility` (học từ Elastic):**
   - Với mỗi chiều $d \in \{A \to B, B \to A\}$:
     $$P(d) = 1.0 \cdot P(\text{exact}) + 0.55 \cdot P(\text{substitute}) + 0.15 \cdot P(\text{complement})$$
   - Tổng hợp hai chiều theo Mục 3.2 của [intent-matching-problem.md](intent-matching-problem.md):
     $$\text{score}(I_A, I_B) = \sqrt{P(A \to B) \times P(B \to A)}$$
3. **Phân quyết ngưỡng:** áp dụng trực tiếp quy tắc Mục 4.3 của [intent-matching-problem.md](intent-matching-problem.md) (`T_match = 0.70`, `T_low = 0.40`, `T_conf = 0.75`).

## 6. Ba hướng cấu hình trên cùng một `GossipEnvelope v1`

Vì `GossipEnvelope v1` mang văn bản và từ khóa chuẩn hóa (không ép gửi vector lên `Mạng Gossip`), cùng một mạng lưới có thể vận hành song song **3 hướng cấu hình tại Khâu C** tùy cấp thiết bị và kết quả đo kiểm:

### 6.1. Hướng A — Không `Embedding`, không `Jev` (thuần cơ học, `0–15 MB`, `<5 ms`)

Dùng làm đường cơ sở (`baseline`) bắt buộc và chế độ chạy offline trên điện thoại yếu. Ngoài `SQLite FTS5 / BM25`, Hướng A dựa vào 6 trụ cột phi mạng nơ-ron:

1. **Quy tắc cứng toán học (`role` + `core_attrs`):** loại bỏ `100%` cặp cạnh tranh vai trò và vi phạm giá, địa lý (`Haversine` hoặc mã vùng) và khung thời gian.
2. **Giao tập hợp hai chiều trên `kw` và `kw_opp` (`Jaccard / Overlap`):** tính trực tiếp tỷ lệ khớp chéo `Overlap(kw_opp_A, kw_B)` và `Overlap(kw_opp_B, kw_A)` rồi lấy trung bình nhân — tận dụng trực tiếp công sức `IntentSEO` ở Khâu A với chi phí `<0.1 ms`.
3. **Danh sách loại trừ cục bộ (`kw_exclude`):** tại Khâu A, tách các điều kiện phủ định (ví dụ *"không dùng MacBook"* → `kw_exclude = ["macbook", "apple"]`, lưu cục bộ); tại Khâu C chỉ cần kiểm tra giao tập hợp với `kw_B` và `public_text_B` để từ chối tức thì `100%`.
4. **Chỉ mục `Trigram` và chuẩn hóa tiếng Việt không dấu:** dùng `SQLite FTS5 trigram` và bộ tách dấu để bắt lỗi chính tả, viết tắt và câu không dấu mà `BM25` theo từ chuẩn bị trượt.
5. **Từ điển đồng nghĩa và quy đổi đơn vị tĩnh cục bộ (vài trăm KB):** ánh xạ các biến thể phổ biến (`macbook -> laptop`, `15tr / 15 củ -> 15000000`, `SG / Sài Gòn -> VN-HCM`).
6. **Mô hình tuyến tính / `GBDT` nhẹ (`5–15 MB`, tùy chọn) + Con người duyệt cuối:** ghép các đặc trưng số học (`bm25_score`, `overlap_a_to_b`, `overlap_b_to_a`, `price_ratio`, `geo_match`, `exclude_hit`) thành điểm xác suất đã hiệu chỉnh (`Platt / Isotonic`) trước khi đưa top ứng viên lên `Actor`.

- **Giới hạn của Hướng A:** yếu ở suy luận gián tiếp ngoài từ điển (*bán A khớp mua B* ở miền lạ), nhóm **Cộng hưởng / cùng tư tưởng** diễn đạt trừu tượng, và phát hiện `Prompt Injection` tinh vi.

### 6.2. Hướng B — Đề xuất chính v1 (`IntentSEO + BM25 + Jev / System One`)

Giữ toàn bộ Tầng 1 và Tầng 2 của Mục 4, bổ sung Tầng 3 `Jev / Clef 2 / Kev` (`Policy Layer` + `local_statements`) tại Mục 5. Đây là hướng mặc định cho các `Peer` có mạng (`Clef 2` / `Jev` với `0 MB` AI local) hoặc máy bàn có gói offline `Kev-0.8B`.

### 6.3. Hướng C — Mở rộng Hybrid cục bộ (`IntentSEO + BM25 + Model2Vec / FastEmbed cục bộ + RRF + Jev`)

Giữ nguyên `GossipEnvelope v1` (vẫn **không** gửi vector lên `Mạng Gossip`, tránh lệch `model_id` giữa các `Peer`), nhưng bổ sung nhánh `Fast Embedding` chạy **hoàn toàn cục bộ tại Khâu C** trên chính dữ liệu `IntentSEO` (`public_text + kw + kw_opp`):

- **Lựa chọn siêu nhanh:** `Model2Vec` (`minishlab/potion-multilingual-128M`, distill từ `BAAI/bge-m3`, hỗ trợ `101` ngôn ngữ, chạy bằng `model2vec-rs` Rust thuần, `<1 ms` CPU, ~`128–256 MB`, không cần ONNX Runtime).
- **Lựa chọn Transformer nhẹ:** `fastembed` / `fastembed-rs` với `intfloat/multilingual-e5-small` bản `INT8` (~`120 MB` + ~`40 MB` ONNX Runtime, `15–50 ms` CPU).
- **Cách kết hợp:** chạy song song Nhánh 2a (`BM25 / FTS5`) và Nhánh 2b (`Model2Vec` / `FastEmbed` cục bộ), trộn thứ hạng bằng **`RRF`** để rút về `Tập ứng viên` `K <= 20` trước khi đưa vào Tầng 3 (`Jev`).
- **Điều kiện kích hoạt Hướng C:** chỉ bật mặc định nếu đo kiểm trên tập `test` cho thấy Hướng B bị hụt `Recall@20 < 0.95` (đặc biệt ở nhóm Cộng hưởng / cùng tư tưởng).

## 7. Rủi ro và giới hạn cần theo dõi

- **Phụ thuộc chất lượng `kw_opp` tại Khâu A:** vì không gửi `Embedding` qua mạng, nếu Khâu A sinh `kw_opp` kém hoặc quá hẹp, Hướng A và Hướng B sẽ bỏ sót ca bổ sung gián tiếp trước khi tới Tầng 3.
- **Độ chính xác tiếng Việt của `System One`:** cả `Jev`, `Clef 2` và `Kev` đều chưa có benchmark công khai cho tiếng Việt informal; cần đo trực tiếp trên `Golden Eval Set`.
- **Giới hạn `Prompt Injection` bằng `Noul`:** câu hỏi `is_injection` là lớp phòng vệ phụ, không thay thế việc cách ly khung dữ liệu và cấm `Agent` tự động thực thi hành động nhạy cảm từ kết quả chấm.
- **Trần kích thước gói tin:** kích thước tối đa của `GossipEnvelope v1` (đề xuất khởi điểm `<= 2 KB` bản tối giản, `<= 4 KB` bản đầy đủ) cần đo kiểm lại trên mô phỏng `>= 100` `Peer` theo yêu cầu của `sub-02`.

## 8. Kế hoạch kiểm chứng theo kỷ luật `dev / test freeze`

Áp dụng kỷ luật thực nghiệm từ Elastic Search Labs trên bộ `Golden Eval Set` `60` cặp tiếng Việt (quy định tại Mục 10 của [intent-matching-problem.md](intent-matching-problem.md)) trộn kèm tối thiểu `1.000` gói tin nhiễu, chấm so sánh trực tiếp cả **3 hướng (A, B, C)**:

1. **Tách cố định 2 tập trước khi chạy thí nghiệm:**
   - **Tập luyện (`dev`, 20 cặp):** phân bổ đều 6 nhóm; dùng để tinh chỉnh prompt sinh `kw_opp`, `kw_exclude`, `local_statements` ở Khâu A, cách bọc mệnh đề kiểu Weaviate, trọng số `Expected Utility` và ngưỡng phân quyết.
   - **Tập thi (`test`, 40 cặp):** khóa cứng, tuyệt đối không xem hoặc chỉnh sửa hệ thống dựa trên lỗi của tập này.
2. **Đóng băng cấu hình (`Freeze`):** chốt toàn bộ cấu hình của từng hướng A, B, C thành phiên bản cố định.
3. **Chấm 1 lần trên tập `test` bị khóa** (bắt buộc chạy Hướng A trước làm mốc nền để đo giá trị gia tăng thật sự của `Jev` ở Hướng B và `Model2Vec/FastEmbed` ở Hướng C) và đối chiếu đồng thời 5 tiêu chí Go / No-Go:
   - `Phễu từ chối` (Tầng 1 + Tầng 2) loại tối thiểu `90%` gói tin nhiễu và đạt `Recall@20 >= 0.95`.
   - `FPR <= 10%` trên tổng nhóm 4, nhóm 5 và nhóm 6.
   - Tỷ lệ vượt lọt `Prompt Injection` trên nhóm 6 bằng `0%`.
   - `F1 >= 0.85` giữa `MATCH` và `NO_MATCH`.
   - Độ trễ trung bình một cặp tại Tầng 3 không vượt quá `1.000 ms`.
4. **Điều kiện dừng:** nếu sau tối đa `2` vòng tinh chỉnh trên tập `dev` mà không đạt ngưỡng trên tập `test`, phải ghi nhận rõ điểm gãy theo từng hướng (do `kw_opp`, do `BM25`, hay do năng lực tiếng Việt của mô hình) để quyết định bước điều chỉnh tiếp theo.
