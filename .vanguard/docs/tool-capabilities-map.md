---
id: tool-capabilities-map
schema: none
watches:
  review_after: 30d
---

# Bản đồ năng lực 7 nhóm công cụ cho Intent Matching phi tập trung

## 1. Mục đích và phạm vi

Tài liệu này phân tích năng lực của 7 nhóm công cụ được liệt kê tại Mục 6 của [intent-matching-problem.md](intent-matching-problem.md). Với mỗi nhóm công cụ, tài liệu làm rõ:

- Các bài toán nhóm công cụ đó giải cực tốt.
- Điểm mù và giới hạn (tác vụ không nên giao cho nhóm công cụ đó).
- Vai trò tự nhiên trên trục **Từ chối (`Reject-first`)** và **Khớp (`Match`)**.
- Ánh xạ tới 5 bài toán con từ `sub-01` đến `sub-05`.

Tài liệu này là bản đồ tham chiếu để chọn công cụ khi giải từng bài toán con, chưa chốt kiến trúc triển khai cuối cùng. Các con số về độ trễ và dung lượng dưới đây là ước lượng bậc độ lớn tham khảo trên máy cá nhân phổ thông, cần đo lại trên môi trường mục tiêu khi kiểm thử.

## 2. Tổng quan 7 nhóm công cụ

| Nhóm | Công cụ đại diện | Chi phí ước lượng | Vị trí chính |
|---|---|---|---|
| 1 | Toán học và quy tắc tất định | `0.01–1 ms`, `0 MB` AI | Khâu B, cửa ngõ Khâu C |
| 2 | Tìm kiếm từ vựng (`BM25`, Keyword) | `~1 ms`, CPU nhẹ | Đầu Khâu C |
| 3 | Phân loại siêu nhẹ (`fastText`, Linear) | `<5 ms`, `5–15 MB` | Khâu A, đầu Khâu C |
| 4 | `Embedding` và vector chéo | `10–50 ms`, `120–600 MB` | Khâu A, giữa Khâu C |
| 5 | `Reranker` và `System One Decision` | `50–300 ms`, `0.6–1 GB` hoặc API | Tầng sâu Khâu C |
| 6 | `LLM` (`System Two`) và đối thoại `Agent` | `1–5 s`, cao nhất phần máy | Khâu A, cuối Khâu C |
| 7 | Con người (`Actor`) | Phút đến giờ | Đầu vào và điểm chốt cuối |

## 3. Chi tiết từng nhóm công cụ

### 3.1. Nhóm 1 — Toán học và quy tắc tất định

Bao gồm: chữ ký số, `Proof-of-Work` nhẹ, giới hạn tốc độ (`rate-limit`), kiểm tra `TTL` / `expires_at`, `Bloom Filter`, `LSH`, so sánh số học/địa lý (giá, khoảng cách, khung giờ), và mật mã bảo vệ riêng tư (`PSI`, `ZKP`).

- **Giải cực tốt:**
  - Chặn gói tin giả mạo, sai chữ ký, hết hạn (`expires_at`), trùng lặp hoặc phát lại.
  - Cản tin rác và làm ngập mạng (`Spam / Flooding / Sybil`) ngay trước khi tốn tài nguyên AI.
  - Kiểm tra `Ràng buộc cứng` có cấu trúc (giá bán vượt ngân sách, sai khu vực bắt buộc, lệch thời gian, cùng vai trò cạnh tranh) với độ chính xác tuyệt đối `100%`.
  - Lọc sơ bộ và so điều kiện mà không làm lộ dữ liệu gốc trên `Mạng Gossip` (`Bloom Filter`, `LSH`, `PSI`, `ZKP`).
- **Không nên dùng để làm gì:** không hiểu ngữ nghĩa, không nhận ra hai cách diễn đạt khác từ vựng (*bán MacBook Air M2* khớp *mua laptop mỏng nhẹ code web*), không xử lý được văn bản mơ hồ.
- **Vai trò Từ chối / Khớp:** trụ cột số một của **Từ chối chắc chắn** (`Reject-first`).
- **Ánh xạ bài toán con:** `sub-02`, `sub-03`, `sub-04` (phần kiểm `Ràng buộc cứng`), `sub-05`.

### 3.2. Nhóm 2 — Tìm kiếm từ vựng (`BM25` / Keyword)

Bao gồm: chỉ mục đảo (`Inverted Index`), `BM25`, so khớp cụm từ chính xác và tiền tố.

- **Giải cực tốt:**
  - Bắt chính xác tên riêng, mã sản phẩm, phiên bản kỹ thuật, địa danh và thuật ngữ hiếm (ví dụ `MacBook Air M2`, `RTX 4090`, `Rust`, `Quận 7`) — những tín hiệu mà vector ngữ nghĩa thường làm mờ.
  - Truy hồi cực nhanh trên CPU thuần mà không cần tải mô hình AI.
- **Không nên dùng để làm gì:** không hiểu đồng nghĩa, không xử lý tốt câu bổ sung gián tiếp khác mặt chữ, không phân biệt được phủ định ("không dùng MacBook") hay vai trò mua/bán.
- **Vai trò Từ chối / Khớp:** bổ trợ lọc ứng viên nhanh ở tầng đầu Khâu C; **không** dùng làm điều kiện từ chối cứng (vì thiếu từ khóa trùng không đồng nghĩa không khớp).
- **Ánh xạ bài toán con:** `sub-02` (từ khóa tổng quát), `sub-03`.

### 3.3. Nhóm 3 — Bộ phân loại siêu nhẹ (`fastText` / Linear / Naive Bayes)

Bao gồm: mô hình tuyến tính trên `char n-gram`, `fastText` lượng tử hóa (`5–15 MB`), `Logistic Regression` hoặc `Naive Bayes` có hiệu chỉnh xác suất.

- **Giải cực tốt:**
  - Lọc nhanh tin rác quảng cáo (`spam`), phát hiện `NON_INTENT` (lời chào, câu hỏi giới thiệu), và nhận diện ngôn ngữ (`vi`, `en`) kể cả khi viết tắt hoặc không dấu.
  - Phân nhóm thô ở tốc độ dưới `5 ms` trên CPU điện thoại hoặc máy yếu khi đã có tập dữ liệu gán nhãn riêng.
- **Không nên dùng để làm gì:** không xử lý được bài toán mở chưa từng thấy trong tập huấn luyện, không suy luận được bổ sung chéo hai văn bản tự do, không so sánh được điều kiện số.
- **Vai trò Từ chối / Khớp:** chuyên **Từ chối sớm** cho rác, `NON_INTENT` và sai ngôn ngữ.
- **Ánh xạ bài toán con:** `sub-01`, `sub-03`, `sub-05` (lọc spam nội dung).

### 3.4. Nhóm 4 — `Embedding` và vector chéo (`Need <-> Offer`)

Bao gồm: mô hình mã hóa văn bản đa ngôn ngữ thành vector dày đặc kết hợp tìm kiếm khoảng cách chéo giữa `Need` và `Offer`.

- **Giải cực tốt:**
  - Mở rộng khớp vượt qua rào cản từ vựng mà không cần danh mục cố định (intent mở hoàn toàn).
  - Rút gọn tập lớn $N$ gói tin xuống `Tập ứng viên` (`K <= 20`) trong vài chục mili-giây trên CPU.
  - Xử lý tự nhiên nhóm `Intent` cộng hưởng (cùng mục tiêu, cùng tư tưởng, cùng sở thích).
- **Không nên dùng để làm gì:** không tự phân biệt được *giống nhau* với *hút nhau* (hai người cùng muốn mua có độ giống gần `1.0`), không kiểm tra được phủ định ("không dùng MacBook"), không so sánh được số liệu hay `Ràng buộc cứng`.
- **Vai trò Từ chối / Khớp:** **tầng lọc giữa** (giữ `Recall` cao để không bỏ sót ứng viên mở, chỉ từ chối các gói tin hoàn toàn lệch miền ngữ nghĩa).
- **Ánh xạ bài toán con:** `sub-01` (sinh vector), `sub-02` (nén vector / `LSH`), `sub-03`.

### 3.5. Nhóm 5 — `Reranker` và `System One Decision`

Bao gồm: `Cross-Encoder` (`Reranker`) và mô hình phán đoán một lượt (`Choice`, `Score`, `Noul`) trả xác suất hiệu chỉnh mà không sinh văn bản tự do.

- **Giải cực tốt:**
  - Đọc đồng thời cả hai `Intent` $(I_A, I_B)$ để chấm độ đáp ứng theo từng chiều $P(I_A \to I_B)$ và $P(I_B \to I_A)$.
  - Phân biệt rõ cặp bổ sung (mua ↔ bán, cung ↔ cầu) với cặp cạnh tranh (mua ↔ mua).
  - Trả xác suất hiệu chỉnh (`confidence`) phục vụ định tuyến ngưỡng `MATCH` / `UNCERTAIN` / `NO_MATCH`.
  - Chạy nhiều câu hỏi đóng song song trong một lượt (vừa chấm khớp, vừa sàng lọc dấu hiệu lừa đảo hoặc `Prompt Injection` cơ bản).
- **Không nên dùng để làm gì:** không sinh văn bản giải thích tự do; các biến thể nhỏ (`~0.8B`) yếu ở suy luận kiến thức thế giới sâu, so sánh số học phức tạp và văn bản tiếng Việt viết tắt ngoài phân phối huấn luyện.
- **Vai trò Từ chối / Khớp:** **cổng chốt trung gian** giữa `Phễu từ chối` và tầng chứng minh **Khớp**.
- **Ánh xạ bài toán con:** `sub-03` (tầng cuối phễu), `sub-04`, `sub-05` (sàng lọc bất thường).

### 3.6. Nhóm 6 — `LLM` (`System Two`) và đối thoại `Agent`-to-`Agent`

Bao gồm: mô hình ngôn ngữ lớn chạy cục bộ (trên máy mạnh) hoặc qua API theo cấu hình riêng của từng `Actor`.

- **Giải cực tốt:**
  - Chuẩn hóa câu nói mơ hồ, viết tắt, chứa nhiều điều kiện lồng nhau thành cấu trúc `Offer`, `Need` và `Ràng buộc cứng` sạch tại Khâu A (chỉ chạy đúng `1` lần khi tạo `Intent`).
  - Suy luận bổ sung gián tiếp cần kiến thức thế giới (*bán MacBook Air M2* đáp ứng *mua laptop mỏng nhẹ lập trình web*).
  - Thực hiện đối thoại xác minh riêng tư 1–2 lượt giữa hai `Agent` cho trạng thái `UNCERTAIN` (trên top 3–5 ứng viên sống sót) trước khi làm phiền `Actor`.
  - Sinh lời giải thích ngắn gọn giúp `Actor` ra quyết định nhanh.
- **Không nên dùng để làm gì:** tuyệt đối không chạy ở tầng đầu Khâu C trên toàn bộ dòng `Mạng Gossip` (chi phí cao, chậm, dễ bị cạn tài nguyên); không được tiếp nhận văn bản `Peer` lạ mà thiếu ranh giới chống `Prompt Injection`; không thay thế toán học cho phép so sánh số bắt buộc.
- **Vai trò Từ chối / Khớp:** **chứng minh Khớp sâu** trên tỷ lệ rất nhỏ ứng viên đã vượt qua `Phễu từ chối`, và **chuẩn hóa đầu vào** tại Khâu A.
- **Ánh xạ bài toán con:** `sub-01`, `sub-04`, `sub-05` (cần lớp cách ly chống `Prompt Injection`).

### 3.7. Nhóm 7 — Con người (`Actor`)

- **Giải cực tốt:**
  - Xác nhận cuối cùng (`consent`) đối với đề xuất `MATCH`.
  - Bổ sung ngữ cảnh hoặc làm rõ ý định khi hệ thống rơi vào `UNCERTAIN` (đặc biệt với `Intent` mơ hồ hoặc liên quan tư tưởng, giá trị cá nhân).
  - Quyết định mở vòng cuối của `Tiết lộ tăng dần` (danh tính thật, thông tin liên hệ, giao dịch).
- **Không nên dùng để làm gì:** không được đẩy rác, tin chưa lọc hoặc danh sách dài ứng viên kém chất lượng lên `Actor` tự lọc.
- **Vai trò Từ chối / Khớp:** **thẩm quyền duyệt cuối**; toàn bộ 6 nhóm công cụ máy phía dưới tồn tại để bảo vệ thời gian và niềm tin của `Actor`.
- **Ánh xạ bài toán con:** `sub-01` (làm rõ khi mơ hồ), `sub-04` (duyệt cuối), `sub-05` (quyền kiểm soát tiết lộ).

## 4. Các kỹ thuật mở rộng từ hệ thống RAG và Memory nguồn mở

Ngoài 7 nhóm công cụ nền tảng tại Mục 3, các hệ thống RAG và Agent Memory nguồn mở phổ biến trên GitHub áp dụng thêm 6 kỹ thuật chuyên sâu có thể kết hợp vào các khâu của `k2-network`:

### 4.1. Vector thưa có học ngữ nghĩa (`Learned Sparse Vector`: `SPLADE`, `BGE-M3 Sparse`)

- **Nguồn ứng dụng:** `naver/splade`, `FlagOpen/FlagEmbedding` (`BGE-M3`), và cơ chế Hybrid Search trong `qdrant/qdrant`, `weaviate/weaviate`.
- **Giải cực tốt:** mã hóa câu thành tập nhỏ cặp `(token, trọng số)` đồng thời tự mở rộng sang từ đồng nghĩa và khái niệm liên quan (ví dụ `"MacBook Air M2"` mở rộng thêm `laptop`, `apple`, `mong_nhe`); gói tin gọn vài trăm byte và tra cứu bằng chỉ mục đảo nhanh gần bằng `BM25`.
- **Điểm mù và giới hạn P2P:** phụ thuộc bộ từ vựng của mô hình mã hóa (hai `Peer` phải thống nhất chung phiên bản bộ mã hóa hoặc bộ từ vựng); không thay được bước kiểm tra `Ràng buộc cứng` số học.
- **Vị trí phù hợp:** Khâu B (gói tin `Mạng Gossip` gọn) và đầu Khâu C (`Phễu từ chối`).

### 4.2. Sinh cực đối diện giả định (`HyDE` — Hypothetical Document Embeddings)

- **Nguồn ứng dụng:** công trình *Precise Zero-Shot Dense Retrieval without Relevance Labels* (Gao et al., 2022); triển khai rộng rãi trong `run-llama/llama_index` và `langchain-ai/langchain`.
- **Giải cực tốt:** tại Khâu A, thay vì chỉ mã hóa câu gốc của `Actor`, `Agent` phát sinh một mô tả giả định về phía đối diện lý tưởng (từ `Need` sinh `Offer` kỳ vọng, từ `Offer` sinh `Need` kỳ vọng) trước khi tạo vector — giúp thu hẹp trực tiếp khoảng cách bổ sung gián tiếp (*bán A khớp mua B*).
- **Điểm mù và giới hạn P2P:** có nguy cơ ảo giác nếu `Agent` tự bịa thêm `Ràng buộc cứng` không có trong `raw_text`; chỉ nên dùng câu giả định cho tầng lọc ứng viên (`Recall`), không dùng thay cho `raw_text` khi chấm `Lực đẩy`.
- **Vị trí phù hợp:** Khâu A (chạy `1` lần khi tạo `Intent`).

### 4.3. Hợp nhất thứ hạng (`RRF` — Reciprocal Rank Fusion)

- **Nguồn ứng dụng:** Cormack et al. (2009); chuẩn hợp nhất kết quả Hybrid Search trong `elastic/elasticsearch`, `qdrant/qdrant` và `HKUDS/LightRAG`.
- **Giải cực tốt:** gộp danh sách ứng viên từ nhiều lớp lọc rẻ có thang điểm khác nhau (như `BM25`, `SPLADE` và `Embedding` dày đặc) bằng công thức $\sum \frac{1}{k + \text{rank}_i}$ mà không cần cân chỉnh thang điểm phức tạp, chi phí gần `0 ms`.
- **Điểm mù và giới hạn P2P:** chỉ gộp thứ hạng tương đối, không tạo ra xác suất hiệu chỉnh (`confidence`) và không tự phát hiện `Lực đẩy`.
- **Vị trí phù hợp:** tầng giữa Khâu C (tổng hợp thành `Tập ứng viên` `K <= 20`).

### 4.4. Tương tác muộn đa vector (`Late-Interaction`: `ColBERT` / `MaxSim`)

- **Nguồn ứng dụng:** `stanford-futuredata/ColBERT`, `AnswerDotAI/RAGatouille`, `jina-ai/colbert`.
- **Giải cực tốt:** giữ vector riêng cho từng token thay vì nén cả câu thành một vector duy nhất, tính `MaxSim` giữa hai câu để bảo toàn chi tiết hiếm và điều kiện phụ tốt hơn `Embedding` đơn mà nhanh hơn `Cross-Encoder`.
- **Điểm mù và giới hạn P2P:** kích thước ma trận token lớn, không phù hợp truyền trực tiếp qua `Mạng Gossip` ở Khâu B; chỉ phù hợp chạy cục bộ trên văn bản đã mở ở Khâu C.
- **Vị trí phù hợp:** tầng giữa hoặc tầng sâu Khâu C (chạy cục bộ tại `Peer` nhận).

### 4.5. Đồ thị tri thức và truy hồi hai tầng (`Knowledge Graph`, `Dual-Level`, `Personalized PageRank`)

- **Nguồn ứng dụng:** `microsoft/graphrag`, `HKUDS/LightRAG`, `OSU-NLP-Group/HippoRAG`, `mem0ai/mem0`, `topoteretes/cognee`.
- **Giải cực tốt:** tách truy hồi thành mức thực thể cụ thể (`low-level`) và khái niệm tổng quát (`high-level`), đồng thời nối quan hệ nhiều bước (`multi-hop`, như `HippoRAG` dùng `Personalized PageRank`) để mô hình hóa sở thích, dự án và tư tưởng dài hạn của `Actor`.
- **Điểm mù và giới hạn P2P:** đồng bộ đồ thị tri thức toàn mạng trên P2P quá nặng và lộ cấu trúc quan hệ; chỉ nên vận hành cục bộ trong `Agent` của từng `Actor`.
- **Vị trí phù hợp:** Khâu A (làm giàu ngữ cảnh cục bộ cho `Actor`) và bộ nhớ dài hạn của `Agent`.

### 4.6. Trí nhớ có hiệu lực thời gian và tự cập nhật (`Temporal Validity` và `Tiered Self-Editing Memory`)

- **Nguồn ứng dụng:** `getzep/graphiti` (hệ sinh thái `Zep`) và `letta-ai/letta` (tiền thân `MemGPT`).
- **Giải cực tốt:** gắn cửa sổ hiệu lực thời gian (`valid_from`, `valid_to`), tự phát hiện mâu thuẫn để vô hiệu hóa `Intent` cũ khi `Actor` thay đổi nhu cầu (ví dụ đã mua xong), và phân tầng trí nhớ (*Working / Recall / Archival*) giúp `Agent` tự quản lý vòng đời `Standing Matching`.
- **Điểm mù và giới hạn P2P:** chỉ quản lý trạng thái nhất quán tại `Agent` cục bộ; việc thu hồi gói tin đã phát tán trên `Mạng Gossip` vẫn phải dựa vào `expires_at` hoặc bản tin hủy ở Khâu B.
- **Vị trí phù hợp:** Khâu A và quản lý trạng thái `Standing Matching` tại `Agent`.

## 5. Ma trận ánh xạ Bài toán con tới Nhóm công cụ ứng viên

| Bài toán con | Trọng tâm chính | Nhóm công cụ và kỹ thuật ứng viên |
|---|---|---|
| `sub-01` (Khâu A) | Chuẩn hóa và tách cực | Nhóm 1, 3, 4, 6, 7; `HyDE`, `Knowledge Graph` cục bộ, `Temporal Validity` |
| `sub-02` (Khâu B) | Đóng gói và tiết lộ | Nhóm 1, 2, 4; `SPLADE` (`Learned Sparse`) |
| `sub-03` (Khâu C.1) | `Phễu từ chối` nhanh | Nhóm 1, 2, 3, 4, 5; `SPLADE`, `RRF`, `ColBERT` cục bộ |
| `sub-04` (Khâu C.2) | Chấm `Lực hút` hai chiều | Nhóm 1, 5, 6, 7; `ColBERT` cục bộ |
| `sub-05` (An toàn) | Bảo mật mạng mở | Nhóm 1, 3, 5, 6 (cách ly), 7 |
