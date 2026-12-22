---
id: sub-01-intent-representation
schema: none
watches:
  review_after: 30d
---

# Bài toán con 1 (Khâu A): Biểu diễn và chuẩn hóa Intent tại Agent phát

## 1. Vị trí trong hệ thống

Tài liệu này phát biểu bài toán con cho **Khâu A** trong luồng tổng thể định nghĩa tại [intent-matching-problem.md](intent-matching-problem.md):

```text
Actor -> Agent phát [Khâu A] -> Khâu B
```

Khâu A chạy cục bộ tại `Agent` của `Actor` phát đúng một lần khi `Actor` tạo hoặc cập nhật một `Intent`. Tài liệu này chỉ phát biểu bài toán, không áp đặt công cụ hay lược đồ triển khai cụ thể.

## 2. Phát biểu bài toán

`Actor` diễn đạt mong muốn bằng văn bản ngôn ngữ tự nhiên tùy ý (`raw_text`), không qua danh mục cố định và có thể viết tắt, thiếu dấu, mơ hồ hoặc chứa nhiều điều kiện lồng nhau.

Bài toán đặt ra cho Khâu A: biến `raw_text` thành một dạng biểu diễn trung gian (`IntentRepresentation`) đủ giàu ngữ nghĩa để các khâu phía sau (Khâu B và Khâu C) có thể định tuyến, lọc nhanh và chấm `Lực hút` hai chiều — đồng thời tách biệt rõ phần thông tin có thể công khai với phần thông tin riêng tư của `Actor`.

## 3. Đầu vào và đầu ra kỳ vọng

### 3.1. Đầu vào

- `raw_text`: văn bản tự do của `Actor` (từ `3` đến `2.000` ký tự sau khi cắt khoảng trắng đầu cuối).
- `language`: mã ngôn ngữ (mặc định `vi`).
- Ngữ cảnh bổ sung của `Actor` (nếu có, như khu vực mặc định hoặc thời hạn mong muốn).

### 3.2. Đầu ra kỳ vọng

Một trong hai trạng thái:

1. **Từ chối tạo `Intent`:** trả về `INVALID_INPUT` (vi phạm biên độ) hoặc `NON_INTENT` (không chứa nhu cầu hay mục tiêu khớp nào).
2. **Tạo `IntentRepresentation` hợp lệ**, phải cho phép khâu sau phân biệt được tối thiểu bốn thành phần:
   - **Cực cung (`Offer`):** `Actor` mang lại gì hoặc là ai.
   - **Cực cầu (`Need`):** `Actor` cần gì hoặc tìm ai.
   - **Các `Ràng buộc cứng`:** điều kiện số, khoảng giá, vị trí, thời gian, vai trò không được phép vi phạm.
   - **Phân vùng riêng tư:** ranh giới giữa phần thông tin được phép đi vào Khâu B (công khai sơ bộ) và phần thông tin giữ lại cục bộ tại `Agent` phát.

## 4. Các trường hợp khó bắt buộc phải xử lý

Một lời giải cho Khâu A phải đối mặt với sáu lớp đầu vào khó sau:

1. **Ngôn ngữ tự nhiên không chuẩn:** viết tắt, không dấu, tiếng lóng, đơn vị tiền Việt Nam không đồng nhất ("15tr", "15 củ", "dưới 2 chục").
2. **Intent quá ngắn và mơ hồ:** ví dụ "mua video" không rõ mua tệp video có sẵn hay thuê người quay dựng.
3. **Intent cộng hưởng không phân tách rõ `Offer`/`Need`:** ví dụ "muốn tìm người cùng học Rust mỗi tối" có `Offer` và `Need` đối xứng nhau.
4. **Intent chứa phủ định hoặc loại trừ:** ví dụ "tìm laptop code nhẹ nhưng không dùng MacBook".
5. **Đa ý định trong một câu:** một `raw_text` gộp hai nhu cầu độc lập cần tách hay giữ chung.
6. **Thông tin nhạy cảm lẫn trong `raw_text`:** số điện thoại, địa chỉ nhà, tài khoản ngân hàng hoặc tên công ty mà `Actor` vô tình gõ vào.

## 5. Câu hỏi mở cần giải quyết

1. `IntentRepresentation` cần giữ cấu trúc mức nào (từ khóa, văn bản chuẩn hóa, cặp `Offer`/`Need`, trường số tách riêng, hay vector ngữ nghĩa) để không làm mất khả năng khớp bổ sung gián tiếp (*bán A khớp mua B*)?
2. Khi `raw_text` mơ hồ, `Agent` phát nên dừng lại hỏi thêm `Actor` ngay tại Khâu A hay cho phép phát bản biểu diễn mở để Khâu C xử lý?
3. Trong phổ 7 nhóm công cụ (Toán học/Regex, phân loại nhẹ, Embedding, System One, LLM, Con người), tổ hợp nào phù hợp nhất cho Khâu A khi Khâu A chỉ chạy một lần cho mỗi `Intent`?
4. Làm sao phát hiện và che giấu thông tin nhạy cảm lẫn trong `raw_text` trước khi chuyển sang Khâu B mà không làm mất `Ràng buộc cứng` cần cho khớp?

## 6. Điều kiện hoàn thành khi giải bài toán con này

Bài toán con 1 được coi là đã giải khi đội phát triển cung cấp được:

- Một đặc tả cấu trúc `IntentRepresentation` cụ thể kèm quy tắc xử lý cho đủ 6 trường hợp khó tại Mục 4.
- Bằng chứng thực nghiệm trên tối thiểu `50` câu tiếng Việt mẫu (gồm cả `NON_INTENT`, câu viết tắt, phủ định và chứa thông tin nhạy cảm) cho thấy tỷ lệ tách đúng `Offer`/`Need`/`Ràng buộc cứng` đạt tối thiểu `90%` và không để lọt thông tin định danh nhạy cảm sang vùng công khai.
