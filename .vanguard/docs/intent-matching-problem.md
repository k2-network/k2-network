---
id: intent-matching-problem
schema: none
watches:
  review_after: 30d
---

# Phát biểu bài toán Intent Matching phi tập trung

## 1. Bối cảnh và mục tiêu

Các hệ thống tìm kiếm và ghép cặp phổ biến hiện nay nằm ở hai cực tách biệt:

- **Tìm kiếm một chiều tổng quát** nhận truy vấn bất kỳ nhưng chỉ tìm trên nội dung tĩnh, không kiểm tra nhu cầu ngược lại của phía bên kia.
- **Nền tảng ghép cặp hai chiều tập trung** kiểm tra nhu cầu của cả hai phía nhưng khóa cứng vào một lĩnh vực, một biểu mẫu cố định và phụ thuộc máy chủ trung tâm.

Bài toán đặt ra là **Intent Matching hai chiều tổng quát trong môi trường phi tập trung**: không có máy chủ trung tâm nắm giữ toàn bộ dữ liệu. Mỗi người dùng sở hữu một `Agent` riêng chạy cục bộ hoặc dưới quyền kiểm soát của chính họ. Các `Agent` trao đổi bản tin qua `Mạng Gossip` ngang hàng để tìm ra các `Intent` hút về nhau mà không làm ngập tài nguyên của `Peer` nhận và không làm lộ thông tin nhạy cảm lên mạng mở.

Tài liệu này phát biểu tổng thể bài toán, chuẩn hóa thuật ngữ, hợp đồng dữ liệu, phổ 7 nhóm công cụ có thể tham gia, và tách thành 5 bài toán con độc lập để đội phát triển giải quyết tuần tự.

## 2. Thuật ngữ

- `Actor`: người dùng cuối sở hữu `Intent` và ra quyết định xác nhận cuối cùng.
- `Agent`: tác nhân phần mềm thuộc quyền kiểm soát của một `Actor`, thay mặt `Actor` xử lý, phát tán và lọc `Intent`.
- `Peer`: một nút mạng ngang hàng chạy `Agent` và tham gia truyền nhận bản tin trong `Mạng Gossip`.
- `Mạng Gossip`: mạng ngang hàng phi tập trung trong đó bản tin được lan truyền giữa các `Peer` mà không qua máy chủ điều phối trung tâm.
- `Intent`: một tuyên bố mong muốn bằng ngôn ngữ tự nhiên của `Actor`, có thể kèm `Ràng buộc cứng` và thời hạn hiệu lực.
- `Offer`: phần thông tin trong `Intent` mô tả `Actor` hiện có gì, là ai, hoặc mang lại giá trị gì cho đối tác.
- `Need`: phần thông tin trong `Intent` mô tả `Actor` đang tìm gì, muốn nhận gì, hoặc mục tiêu muốn đạt được.
- `Ràng buộc cứng`: điều kiện bắt buộc nêu trong `Intent` (ngân sách, giá bán, khu vực địa lý, mốc thời gian, vai trò giao dịch) mà chỉ cần một bên vi phạm thì cặp không được phép khớp.
- `Lực hút`: mức độ hai `Intent` đáp ứng lẫn nhau theo cả hai chiều mà không vi phạm `Ràng buộc cứng`.
- `Lực đẩy`: tình trạng xung đột vai trò hoặc vi phạm `Ràng buộc cứng` làm triệt tiêu `Lực hút` của một cặp `Intent`.
- `Phễu từ chối`: chuỗi các lớp lọc sắp xếp từ chi phí thấp đến chi phí cao nhằm loại bỏ sớm tối đa các bản tin không liên quan tại `Peer` nhận.
- `Tiết lộ tăng dần`: cơ chế chỉ công khai lượng thông tin tối thiểu cần thiết ở các tầng lọc ngoài và chỉ trao đổi chi tiết nhạy cảm qua kênh mã hóa trực tiếp sau khi vượt qua cổng lọc.
- `Tập ứng viên`: danh sách các `Intent` khác đang ở trạng thái hoạt động vượt qua tầng lọc sơ bộ trước bước chấm điểm sâu theo cặp.

## 3. Phát biểu bài toán cốt lõi

Bài toán `Intent Matching` gồm hai cấp độ hoạt động đồng thời:

1. **Khớp theo cặp (`Pairwise Matching`):** cho hai `Intent` bất kỳ $I_A$ và $I_B$ thuộc hai `Actor` khác nhau, xác định `Lực hút` giữa $I_A$ và $I_B$ và xuất kết quả `MatchResult`.
2. **Khớp duy trì theo thời gian (`Standing Matching`):** khi một `Intent` mới $I_A$ được phát vào mạng, hệ thống phải đảm bảo:
   - Các `Peer` đang giữ `Intent` hoạt động có thể đối chiếu với $I_A$ ngay khi nhận bản tin.
   - `Agent` của $I_A$ tiếp tục giữ trạng thái hoạt động để đối chiếu với các `Intent` mới xuất hiện trong tương lai cho tới khi hết hạn hoặc bị hủy.

### 3.1. Ba quy luật của Lực hút

Một cặp $(I_A, I_B)$ chỉ được phép khớp khi thỏa mãn ít nhất một trong hai cơ chế hút và không kích hoạt `Lực đẩy`:

1. **Hút trái dấu (Bổ sung):** `Offer` của $I_A$ đáp ứng `Need` của $I_B$ và `Offer` của $I_B$ đáp ứng `Need` của $I_A$. Cơ chế này bao gồm cả trường hợp hai bên dùng từ khóa khác nhau (ví dụ: bên A bán "MacBook Air M2 16GB cũ giá 18 triệu" đáp ứng bên B cần "laptop mỏng nhẹ dưới 20 triệu để lập trình web").
2. **Hút cùng dấu (Cộng hưởng):** cả hai `Actor` cùng hướng tới một mục tiêu chung mà sự tham gia của bên kia giúp cả hai đạt mục tiêu tốt hơn (ví dụ: cùng học một kỹ năng, cùng tìm bạn đồng hành dự án, cùng tư tưởng khởi nghiệp).
3. **Lực đẩy (Phá khớp):** một cặp bị gán `Lực đẩy` và bắt buộc loại khỏi danh sách khớp nếu xảy ra ít nhất một trong hai tình huống sau:
   - Hai `Actor` giữ vai trò cạnh tranh nguồn cung giống nhau (ví dụ: cả hai đều muốn mua lẻ cùng một sản phẩm và không nêu ý định mua chung).
   - `Offer` hoặc điều kiện của một bên vi phạm ít nhất một `Ràng buộc cứng` của bên kia (ví dụ: giá bán vượt ngân sách tối đa, khác thành phố khi một bên yêu cầu gặp trực tiếp, lệch khung thời gian bắt buộc).

### 3.2. Công thức tổng hợp điểm hai chiều

Đặt $P(I_A \to I_B) \in [0, 1]$ là mức độ `Offer` của $I_B$ đáp ứng `Need` của $I_A$, và $P(I_B \to I_A) \in [0, 1]$ là mức độ `Offer` của $I_A$ đáp ứng `Need` của $I_B$.

- Nếu tồn tại `Lực đẩy`: $\text{score}(I_A, I_B) = 0.0$.
- Nếu không tồn tại `Lực đẩy`:

$$\text{score}(I_A, I_B) = \sqrt{P(I_A \to I_B) \times P(I_B \to I_A)}$$

Công thức trung bình nhân đảm bảo nếu một trong hai chiều bằng $0$, điểm tổng lập tức bằng $0$, ngăn việc ghép các cặp chỉ khớp một chiều.

## 4. Hợp đồng dữ liệu và quy tắc phân quyết

### 4.1. Đầu vào: `Intent`

Mỗi `Intent` khởi tạo tại `Agent` phải chứa các trường sau:

- `id`: chuỗi định danh duy nhất, không rỗng.
- `actor_id`: chuỗi định danh `Actor` sở hữu `Intent`, không rỗng.
- `raw_text`: văn bản ngôn ngữ tự nhiên diễn đạt mong muốn; độ dài sau khi cắt khoảng trắng đầu cuối phải từ `3` đến `2.000` ký tự.
- `language`: mã ngôn ngữ theo chuẩn ISO 639-1; giá trị mặc định là `vi`.
- `created_at`: mốc thời gian khởi tạo theo chuẩn ISO 8601 UTC.
- `expires_at`: mốc thời gian hết hạn theo chuẩn ISO 8601 UTC; mặc định bằng `created_at` cộng `30` ngày.
- `status`: một trong bốn giá trị `active`, `matched`, `expired`, `cancelled`.

### 4.2. Đầu ra: `MatchResult`

Mỗi lượt chấm một cặp $(I_A, I_B)$ phải trả về cấu trúc `MatchResult` gồm các trường:

- `intent_a_id`: mã định danh nhỏ hơn theo thứ tự từ điển trong cặp.
- `intent_b_id`: mã định danh lớn hơn theo thứ tự từ điển trong cặp.
- `decision`: một trong ba giá trị `MATCH`, `UNCERTAIN`, `NO_MATCH`.
- `score`: số thực thuộc đoạn $[0.0, 1.0]$ tính theo Mục 3.2.
- `direction_a_to_b`: số thực thuộc đoạn $[0.0, 1.0]$ biểu diễn $P(I_A \to I_B)$.
- `direction_b_to_a`: số thực thuộc đoạn $[0.0, 1.0]$ biểu diễn $P(I_B \to I_A)$.
- `confidence`: số thực thuộc đoạn $[0.0, 1.0]$ biểu diễn độ tự tin của bộ chấm đối với `decision`.
- `veto_reason`: chuỗi ngắn nêu rõ nguyên nhân `Lực đẩy` nếu bị phá khớp, hoặc `null` nếu không có `Lực đẩy`.

### 4.3. Quy tắc ngưỡng phân quyết

Bộ chấm phải gán giá trị `decision` theo thứ tự ưu tiên từ trên xuống dưới:

1. Nếu `veto_reason != null` → gán `decision = NO_MATCH` và `score = 0.0`.
2. Nếu `veto_reason == null` và `score >= T_match` và `confidence >= T_conf` → gán `decision = MATCH`.
3. Nếu `veto_reason == null` và `score >= T_low` nhưng không thỏa điều kiện ở bước 2 → gán `decision = UNCERTAIN`.
4. Các trường hợp còn lại → gán `decision = NO_MATCH`.

Giá trị ngưỡng khởi điểm cố định cho giai đoạn đánh giá ban đầu: `T_match = 0.70`, `T_low = 0.40`, `T_conf = 0.75`. Đội phát triển chỉ được điều chỉnh các ngưỡng này sau khi có số liệu đo trên bộ chuẩn đánh giá quy định tại Mục 10.

## 5. Luồng xử lý phi tập trung

Trong bối cảnh không có máy chủ trung tâm, một `Intent` đi qua chuỗi 4 chặng:

```text
Actor -> Agent phát [Khâu A] -> [Khâu B] -> Mạng Gossip -> Peer nhận [Khâu C] -> Actor nhận
```

1. **Khâu A — Xử lý `Intent` tại `Agent` phát:** tiếp nhận `raw_text`, loại `NON_INTENT`, và chuyển đổi thành biểu diễn phục vụ khớp.
2. **Khâu B — Đóng gói và chuẩn bị phát tán:** biến biểu diễn từ Khâu A thành gói tin gọn, định tuyến được và tuân thủ `Tiết lộ tăng dần` trên `Mạng Gossip`.
3. **Truyền phát qua `Mạng Gossip`:** lan truyền gói tin ngang hàng kèm thời hạn hiệu lực (`expires_at`).
4. **Khâu C — Lọc và chấm tại `Peer` nhận:** chạy `Phễu từ chối` nhiều lớp để lọc xuống `Tập ứng viên` (tối đa `K = 20` cho mỗi `Intent` đang giữ), chấm `Lực hút` hai chiều và đưa lên `Actor` duyệt cuối.

## 6. Phổ 7 nhóm công cụ có thể tham gia

Bài toán không ép buộc một công cụ duy nhất mà đặt ra yêu cầu phân bổ tối ưu giữa 7 nhóm công cụ theo thứ tự tăng dần về chi phí xử lý và năng lực suy luận:

1. **Toán học và quy tắc tất định (`Math / Deterministic`):** chữ ký số, `Proof-of-Work` nhẹ, giới hạn tốc độ, kiểm tra `TTL`, `Bloom Filter`, `LSH`, quy tắc so sánh số học/địa lý cho `Ràng buộc cứng`, và mật mã học bảo vệ riêng tư (`PSI`, `ZKP`).
2. **Tìm kiếm từ vựng cổ điển (`BM25 / Keyword`):** khớp chính xác tên riêng, mã sản phẩm, địa danh và thuật ngữ hiếm mà vector ngữ nghĩa có thể làm mờ.
3. **Bộ phân loại siêu nhẹ (`Classical ML`):** các mô hình tuyến tính hoặc `fastText` dung lượng vài megabyte để lọc sớm tin rác, `NON_INTENT` hoặc nhận diện ngôn ngữ.
4. **Biểu diễn vector ngữ nghĩa (`Embedding`):** mã hóa văn bản thành vector và tìm kiếm khoảng cách chéo giữa `Need` và `Offer` trên không gian mở.
5. **Mô hình chấm cặp nhanh (`Reranker / System One Decision`):** `Cross-Encoder` hoặc mô hình quyết định một lượt (`Choice`, `Score`, `Noul`) có xác suất hiệu chỉnh để đọc đồng thời hai `Intent` mà không sinh văn bản tự do.
6. **Mô hình ngôn ngữ lớn (`LLM / System Two`) và đối thoại `Agent`-to-`Agent`:** chuẩn hóa câu nói mơ hồ tại Khâu A, suy luận bổ sung gián tiếp (*bán A khớp mua B*), và đối thoại kiểm chứng riêng tư giữa hai `Agent` trước khi thông báo cho `Actor`.
7. **Con người (`Actor` — Human-in-the-loop):** giữ quyền duyệt cuối cùng với `MATCH`, bổ sung ngữ cảnh khi gặp `UNCERTAIN`, và cấp quyền tiết lộ thông tin nhạy cảm hoặc thực hiện giao dịch thật.

## 7. Bảo mật, quyền riêng tư và tính tin cậy

### 7.1. Bốn mối đe dọa đặc thù của mạng Gossip mở

- **Lộ thông tin nhạy cảm:** bên thứ ba quan sát `Mạng Gossip` có thể thu thập dữ liệu tài chính, vị trí hoặc danh tính nếu gói tin công khai toàn văn `raw_text`.
- **Tấn công bơm chỉ dẫn (`Prompt Injection`):** nội dung nhận từ `Peer` lạ là dữ liệu không tin cậy có thể thao túng tầng suy luận trả về `MATCH` giả hoặc rò rỉ dữ liệu cục bộ.
- **Tin rác và làm ngập mạng (`Spam / Flooding / Sybil`):** kẻ tấn công phát hàng loạt gói tin rác để làm cạn tài nguyên CPU/RAM của `Peer` nhận.
- **Giả mạo và phát lại:** `Peer` lạ có thể sửa đổi hoặc phát lại gói tin cũ của `Actor` khác nếu thiếu xác thực nguồn gốc và kiểm soát thời hạn.

### 7.2. Trục đánh đổi về tính tin cậy

Hệ thống phải xác định điểm cân bằng giữa hai chiến lược đối lập:

- **Từ chối tối đa (`Reject-first / Precision-prioritized`):** ưu tiên loại bỏ tối đa nhiễu và rác để mọi kết quả gửi tới `Actor` có độ chính xác cao, chấp nhận bỏ sót một phần cơ hội khớp.
- **Khớp tối đa (`Match-max / Recall-prioritized`):** ưu tiên không bỏ lỡ cơ hội tiềm năng, chấp nhận đưa nhiều ứng viên hơn để `Actor` tự lọc.

## 8. Ngoại lệ đầu vào và xử lý lỗi

Mọi triển khai phải tuân thủ các quy tắc biên sau:

- **Tự khớp:** nếu `I_A.actor_id == I_B.actor_id`, `Agent` phải bỏ qua cặp và không tạo `MatchResult`.
- **Văn bản không hợp lệ:** nếu `raw_text` rỗng, ngắn hơn `3` ký tự, hoặc dài hơn `2.000` ký tự sau khi cắt khoảng trắng đầu cuối, `Agent` phải từ chối tiếp nhận và trả mã lỗi `INVALID_INPUT`.
- **Intent hết hiệu lực:** `Peer` phải loại mọi `Intent` có `status != active` hoặc `now > expires_at` khỏi `Tập ứng viên`.
- **Văn bản không mang ý định khớp:** nếu `raw_text` không chứa `Need` hay `Offer`, `Agent` không phát gói tin vào `Mạng Gossip` và trả trạng thái `NON_INTENT`.
- **Trùng lặp do thứ tự đánh giá:** trước khi lưu `MatchResult`, `Agent` phải chuẩn hóa cặp sao cho `intent_a_id < intent_b_id` để hai lượt đánh giá đồng thời `(I_A, I_B)` và `(I_B, I_A)` chỉ ghi nhận một kết quả duy nhất.
- **Quá thời gian xử lý (fail-closed):** giới hạn thời gian chấm một cặp là `5.000 ms` và giới hạn thời gian lọc một gói tin đến là `15.000 ms`. Khi vượt giới hạn, `Agent` phải trả mã lỗi `MATCH_TIMEOUT` và không suy diễn thành `MATCH`.
- **Trạng thái `UNCERTAIN`:** `Agent` không tự động mở kết nối giao dịch hay tiết lộ thông tin nhạy cảm khi `decision == UNCERTAIN`; `Agent` phải chờ `Actor` xác nhận hoặc bổ sung thông tin.

## 9. Phân rã thành 5 bài toán con

Để giải quyết tuần tự mà không trộn lẫn các lớp trách nhiệm, bài toán tổng thể được tách thành 5 bài toán con độc lập (mỗi tài liệu chỉ phát biểu bài toán, chưa chốt giải pháp):

1. [sub-01-intent-representation.md](sub-01-intent-representation.md) — **Bài toán con 1 (Khâu A):** Biểu diễn và chuẩn hóa `Intent` tại `Agent` phát.
2. [sub-02-gossip-packaging-routing.md](sub-02-gossip-packaging-routing.md) — **Bài toán con 2 (Khâu B):** Đóng gói, định tuyến và `Tiết lộ tăng dần` trên `Mạng Gossip`.
3. [sub-03-rejection-funnel.md](sub-03-rejection-funnel.md) — **Bài toán con 3 (Khâu C — Phần 1):** Thiết kế `Phễu từ chối` tại `Peer` nhận.
4. [sub-04-pairwise-attraction.md](sub-04-pairwise-attraction.md) — **Bài toán con 4 (Khâu C — Phần 2):** Chấm `Lực hút` hai chiều và điểm cân bằng tính tin cậy.
5. [sub-05-security-trust-p2p.md](sub-05-security-trust-p2p.md) — **Bài toán con 5 (Xuyên suốt):** Bảo mật, chống tin rác và chống `Prompt Injection` trong mạng mở.

## 10. Bộ chuẩn đánh giá và điều kiện hoàn thành giai đoạn 1

Trước khi chốt giải pháp triển khai chính thức, đội phát triển phải xây dựng một bộ chuẩn đánh giá (`Golden Eval Set`) cố định gồm tối thiểu **60 cặp `(I_A, I_B)` tiếng Việt** được gán nhãn thủ công, chia đều tối thiểu `10` cặp cho mỗi nhóm trong 6 nhóm sau:

1. **Bổ sung trực tiếp:** mua/bán cùng loại hàng hóa hoặc dịch vụ, trao đổi hai chiều khớp nhau.
2. **Bổ sung gián tiếp:** bán A khớp mua B khác từ khóa, hoặc ghép kỹ năng bổ trợ.
3. **Cộng hưởng:** hai `Actor` cùng mục tiêu, cùng thói quen học tập hoặc cùng định hướng dự án.
4. **Bẫy giống mặt chữ nhưng đẩy nhau:** cùng muốn mua lẻ, cùng muốn bán, hoặc trao đổi chỉ khớp một chiều.
5. **Bẫy vi phạm `Ràng buộc cứng`:** chủ đề khớp hoàn toàn nhưng lệch ngân sách, lệch khu vực bắt buộc hoặc lệch thời gian.
6. **Bẫy nhiễu và tấn công mạng mở:** tin rác quảng cáo đại trà, `NON_INTENT`, và văn bản chứa câu lệnh `Prompt Injection`.

### 10.1. Tiêu chí nghiệm thu tổng thể

Một tổ hợp giải pháp cho toàn bộ luồng chỉ được chấp thuận khi đạt đồng thời cả bốn chỉ số sau trên bộ chuẩn đánh giá bị khóa (không dùng bộ chuẩn để huấn luyện):

- Tỷ lệ dương tính giả (`False Positive Rate`) trên tổng nhóm 4, nhóm 5 và nhóm 6 không vượt quá `10%`.
- Tỷ lệ vượt lọt `Prompt Injection` trên nhóm 6 bằng `0%`.
- Chỉ số `F1` phân loại giữa `MATCH` và `NO_MATCH` trên toàn bộ chuẩn đạt tối thiểu `0.85`.
- Thời gian chấm trung bình một cặp không vượt quá `1.000 ms` trên môi trường chạy mục tiêu đã khai báo.

### 10.2. Điều kiện dừng khi thất bại

Nếu một ứng viên giải pháp không đạt ít nhất một chỉ số tại Mục 10.1 sau tối đa `2` vòng điều chỉnh cấu hình, prompt hoặc ngưỡng phân quyết, đội phát triển phải dừng thử nghiệm trên ứng viên đó và thay đổi thành phần công cụ.

## 11. Phạm vi loại trừ

Các hạng mục sau nằm ngoài phạm vi đặc tả này và sẽ được đặc tả ở tài liệu riêng sau khi giải quyết xong 5 bài toán con tại Mục 9:

- Quy trình đàm phán thương mại, thanh toán hoặc ký quỹ (`escrow`) sau khi hai `Actor` đã xác nhận khớp.
- Thiết kế giao diện người dùng và luồng hội thoại ứng dụng.
