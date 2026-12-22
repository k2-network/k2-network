---
id: sub-03-rejection-funnel
schema: none
watches:
  review_after: 30d
---

# Bài toán con 3 (Khâu C — Phần 1): Thiết kế Phễu từ chối tại Peer nhận

## 1. Vị trí trong hệ thống

Tài liệu này phát biểu bài toán con cho **phần đầu của Khâu C** trong luồng tổng thể định nghĩa tại [intent-matching-problem.md](intent-matching-problem.md):

```text
Mạng Gossip -> Peer nhận [Phễu từ chối] -> Tập ứng viên (K <= 20) -> Chấm Lực hút
```

Tài liệu này chỉ phát biểu bài toán lọc và tối ưu chi phí từ chối tại `Peer` nhận, không áp đặt thứ tự công cụ hay mô hình cụ thể.

## 2. Phát biểu bài toán

Trong `Mạng Gossip` mở, một `Peer` nhận đang giữ một số lượng nhỏ `Intent` hoạt động của chính `Actor` nhưng phải tiếp nhận dòng gói tin liên tục từ rất nhiều `Peer` khác. Phần lớn (thường trên 95%) gói tin đến là không liên quan hoặc là tin rác.

Bài toán đặt ra cho `Phễu từ chối`: xây dựng một chuỗi các lớp lọc tăng dần chi phí sao cho:

1. **Từ chối tối đa ở chi phí tối thiểu:** loại bỏ phần lớn gói tin không liên quan ngay ở các lớp đầu tiêu tốn rất ít CPU và RAM.
2. **Không loại nhầm cặp khớp thật (giữ `Recall` đủ cao):** các lớp lọc rẻ ở đầu phễu không được vô tình loại bỏ các cặp bổ sung gián tiếp (*bán A khớp mua B*) hay cộng hưởng khác từ vựng.
3. **Bảo vệ tài nguyên cục bộ:** `Peer` chạy trên máy cá nhân không bị treo, tràn bộ nhớ hoặc cạn hạn mức gọi dịch vụ AI khi lưu lượng mạng tăng đột biến.

## 3. Đầu vào và đầu ra kỳ vọng

### 3.1. Đầu vào

- Dòng gói tin `GossipEnvelope` đến từ `Mạng Gossip`.
- Tập `Intent` đang ở trạng thái `active` thuộc `Actor` cục bộ.
- Ngân sách tài nguyên cục bộ của `Peer` (giới hạn thời gian lọc tối đa `15.000 ms` mỗi lượt, giới hạn CPU/RAM và hàng đợi xử lý).

### 3.2. Đầu ra kỳ vọng

- Quyết định loại bỏ sớm (`REJECT`) kèm lý do tầng nào đã loại (phục vụ đo lường hiệu quả phễu), hoặc
- Đưa vào `Tập ứng viên` có kích thước tối đa `K = 20` cho mỗi `Intent` cục bộ để chuyển sang bước chấm `Lực hút` hai chiều (Bài toán con 4).

## 4. Các thách thức và điều kiện biên

1. **Đánh đổi giữa tốc độ từ chối và tỷ lệ bỏ sót:** lọc quá chặt bằng từ khóa hoặc khoảng cách vector quá hẹp sẽ loại rất nhanh nhưng giết chết các ca bổ sung gián tiếp (*bán MacBook Air M2* ↔ *mua laptop nhẹ code web*).
2. **Bẫy tương đồng giả ở tầng lọc giữa:** hai `Intent` cùng muốn mua một món có độ giống vector rất cao nhưng là `Lực đẩy`; nếu để lọt quá nhiều cặp này sẽ làm chật `Tập ứng viên` `K = 20` và đẩy ứng viên thật ra ngoài.
3. **Đột biến lưu lượng (`Burst Traffic`):** khi hàng nghìn gói tin đổ về trong vài giây, `Phễu từ chối` phải có cơ chế giảm tải có kiểm soát (xếp hàng ưu tiên, lấy mẫu hoặc cắt tầng đắt) thay vì treo toàn bộ `Agent`.
4. **Tính không đồng nhất của phần cứng `Peer`:** cùng một mạng lưới nhưng có `Peer` chạy trên điện thoại/laptop yếu (chỉ có CPU) và có `Peer` chạy trên máy mạnh có GPU.

## 5. Câu hỏi mở cần giải quyết

1. Trong 7 nhóm công cụ (Toán học/quy tắc cứng, `BM25`/từ vựng, phân loại nhẹ, Embedding chéo, Reranker/System One, LLM, Con người), những nhóm nào nên nằm trong `Phễu từ chối` và theo thứ tự nào?
2. Tỷ lệ gói tin cần bị loại ở từng tầng là bao nhiêu (ví dụ tầng Toán học loại bao nhiêu phần trăm, tầng Vector loại bao nhiêu phần trăm) để chi phí trung bình mỗi gói tin đến nằm trong ngưỡng chịu tải của máy cá nhân?
3. Khi `Peer` quá tải hoặc vượt quá `15.000 ms`, chính sách cắt tải (`load shedding`) cụ thể là gì để không rơi vào trạng thái suy diễn `MATCH` sai (fail-closed)?
4. Cơ chế tự thích nghi nào cho phép `Peer` yếu và `Peer` mạnh cùng vận hành `Phễu từ chối` trên chung một định dạng gói tin từ Khâu B?

## 6. Điều kiện hoàn thành khi giải bài toán con này

Bài toán con 3 được coi là đã giải khi đội phát triển cung cấp được:

- Thiết kế số tầng, công cụ từng tầng, điều kiện chuyển tầng và chính sách cắt tải khi quá tải.
- Kết quả đo thực tế trên luồng giả lập gồm cả `Golden Eval Set` (60 cặp) trộn với tối thiểu `1.000` gói tin nhiễu cho thấy: `Phễu từ chối` loại được tối thiểu `90%` gói tin nhiễu trước khi chạm tầng chấm sâu, đồng thời giữ lại tối thiểu `95%` các cặp `MATCH` thật trong `Tập ứng viên` (`Recall@20 >= 0.95`).
