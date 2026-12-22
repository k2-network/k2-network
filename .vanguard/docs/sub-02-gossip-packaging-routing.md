---
id: sub-02-gossip-packaging-routing
schema: none
watches:
  review_after: 30d
---

# Bài toán con 2 (Khâu B): Đóng gói, định tuyến và Tiết lộ tăng dần trên Mạng Gossip

## 1. Vị trí trong hệ thống

Tài liệu này phát biểu bài toán con cho **Khâu B** trong luồng tổng thể định nghĩa tại [intent-matching-problem.md](intent-matching-problem.md):

```text
Khâu A -> [Khâu B] -> Mạng Gossip -> Peer nhận
```

Khâu B là ranh giới giữa vùng dữ liệu riêng tư cục bộ của `Agent` phát và môi trường công khai không tin cậy của `Mạng Gossip`. Tài liệu này chỉ phát biểu bài toán, không áp đặt giao thức hay cấu trúc gói tin cụ thể.

## 2. Phát biểu bài toán

Trong mạng phi tập trung không có máy chủ đánh chỉ mục trung tâm, nếu mọi `Agent` phát toàn bộ `Intent` tới tất cả `Peer`, mạng sẽ nghẽn băng thông và lộ toàn bộ thông tin riêng tư. Ngược lại, nếu ẩn thông tin quá kỹ hoặc chia kênh quá hẹp, hai `Intent` thật sự hút nhau sẽ không bao giờ gặp nhau.

Bài toán đặt ra cho Khâu B: đóng gói đầu ra của Khâu A thành một gói tin lan truyền trên `Mạng Gossip` sao cho cân bằng được đồng thời ba mục tiêu xung đột nhau:

1. **Khả năng tìm thấy (`Discoverability`):** hai `Intent` bổ sung hoặc cộng hưởng (kể cả khác mặt chữ như *bán A khớp mua B*) phải có xác suất cao đi tới đúng `Peer` của nhau.
2. **Gọn nhẹ về băng thông và lưu trữ:** kích thước gói tin và số bước lan truyền phải đủ nhỏ để `Peer` chạy trên máy cá nhân có thể tham gia mạng.
3. **Bảo vệ quyền riêng tư (`Tiết lộ tăng dần`):** gói tin công khai trên `Mạng Gossip` chỉ được chứa lượng thông tin tối thiểu phục vụ định tuyến và lọc sơ bộ; chi tiết nhạy cảm chỉ được trao đổi trực tiếp 1-1 sau khi vượt cổng lọc.

## 3. Đầu vào và đầu ra kỳ vọng

### 3.1. Đầu vào

- `IntentRepresentation` từ Khâu A (đã tách phần công khai và phần riêng tư).
- Siêu dữ liệu bắt buộc của `Intent`: `id`, thời điểm tạo (`created_at`), thời hạn hiệu lực (`expires_at`).
- Khóa định danh mật mã của `Agent` phát (không nhất thiết gắn với danh tính thật của `Actor`).

### 3.2. Đầu ra kỳ vọng

- Một gói tin `GossipEnvelope` có chữ ký nguồn gốc, giới hạn kích thước tối đa xác định, kèm `TTL` gắn với `expires_at`.
- Tập khóa định tuyến hoặc kênh phát tán trên `Mạng Gossip` (nếu mạng có phân vùng theo chủ đề hoặc không gian ngữ nghĩa).
- Bản thiết kế giao thức bắt tay tiếp theo (từ gói tin công khai sang kênh mã hóa trực tiếp giữa hai `Peer` khi vượt qua tầng lọc sơ bộ).

## 4. Các thách thức cốt lõi

1. **Xung đột giữa định tuyến rời rạc và `Intent` mở:** các mạng ngang hàng truyền thống định tuyến tốt theo khóa rời rạc (tên kênh, mã băm chính xác), nhưng `Intent` ngôn ngữ tự nhiên có tính liên tục và không có danh mục đóng cố định.
2. **Lệch chiều `Offer` và `Need` khi định tuyến:** `Peer` phát `Offer` và `Peer` phát `Need` phải gặp nhau ở cùng một vùng định tuyến dù hai bên mô tả từ hai góc nhìn ngược nhau.
3. **Rò rỉ suy diễn (`Inference Leakage`):** ngay cả khi không gửi `raw_text`, vector ngữ nghĩa thô hoặc tập từ khóa chi tiết vẫn có thể bị đảo ngược để đoán nội dung gốc của `Actor`.
4. **Vòng đời gói tin (`Standing Matching`):** khi `Peer` mới tham gia mạng sau thời điểm gói tin được phát, làm sao `Intent` cũ còn hiệu lực vẫn gặp được `Intent` mới mà không phải phát lại vô hạn gây ngập mạng?

## 5. Câu hỏi mở cần giải quyết

1. Gói tin công khai `GossipEnvelope` nên mang biểu diễn nào (từ khóa tổng quát, `Bloom Filter`, mã băm cục bộ `LSH`, vector nén, bản tóm tắt ẩn danh, hay kết hợp)?
2. `Mạng Gossip` nên phát toàn cục trong một vùng chung hay phân mảnh theo kênh/cụm ngữ nghĩa? Nếu phân mảnh, xử lý ra sao với các `Intent` nằm ở ranh giới giữa hai cụm?
3. Ranh giới chính xác của `Tiết lộ tăng dần` là gì: trường nào đi công khai ở vòng 1 (trên `Mạng Gossip`), trường nào chỉ mở ở vòng 2 (kênh mã hóa 1-1 giữa hai `Agent`), và trường nào chỉ mở ở vòng 3 (sau khi hai `Actor` đồng ý)?
4. Cơ chế nào giải quyết bài toán lệch thời điểm (gói tin cũ gặp `Peer` mới vào mạng) trong phạm vi `expires_at` mà không cần máy chủ lưu trữ trung tâm?

## 6. Điều kiện hoàn thành khi giải bài toán con này

Bài toán con 2 được coi là đã giải khi đội phát triển cung cấp được:

- Đặc tả cấu trúc `GossipEnvelope`, giới hạn kích thước gói tin tối đa, và sơ đồ 3 vòng của `Tiết lộ tăng dần`.
- Mô phỏng hoặc thử nghiệm trên mạng giả lập tối thiểu `100` `Peer` chứng minh hai `Intent` khớp nhau (bao gồm cả nhóm bổ sung gián tiếp) có tỷ lệ gặp nhau đạt ngưỡng đề ra mà không lộ trường riêng tư trong gói tin công khai.
