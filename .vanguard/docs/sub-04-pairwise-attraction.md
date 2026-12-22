---
id: sub-04-pairwise-attraction
schema: none
watches:
  review_after: 30d
---

# Bài toán con 4 (Khâu C — Phần 2): Chấm Lực hút hai chiều và điểm cân bằng tính tin cậy

## 1. Vị trí trong hệ thống

Tài liệu này phát biểu bài toán con cho **phần sau của Khâu C** trong luồng tổng thể định nghĩa tại [intent-matching-problem.md](intent-matching-problem.md):

```text
Tập ứng viên (K <= 20) -> [Chấm Lực hút hai chiều] -> MatchResult -> Actor duyệt cuối
```

Tài liệu này chỉ phát biểu bài toán chấm điểm theo cặp, hiệu chỉnh xác suất và lựa chọn chiến lược tạo niềm tin cho `Actor`, không áp đặt mô hình hay thuật toán cụ thể.

## 2. Phát biểu bài toán

Khi một ứng viên $I_B$ lọt vào `Tập ứng viên` của $I_A$, hệ thống phải trả lời chính xác câu hỏi: **hai `Intent` này có thật sự hút về nhau theo cả hai chiều và không dính `Lực đẩy` hay không?**

Bài toán gồm ba thách thức gắn chặt với nhau:

1. **Đánh giá ngữ nghĩa hai chiều và `Ràng buộc cứng`:** tính đúng $P(I_A \to I_B)$, $P(I_B \to I_A)$ và phát hiện mọi `Lực đẩy` (vai trò cạnh tranh, lệch giá, lệch khu vực, lệch thời gian), bao gồm cả trường hợp bổ sung gián tiếp (*bán A khớp mua B*) và cộng hưởng mục tiêu.
2. **Hiệu chỉnh độ tự tin (`Calibration`):** giá trị `confidence` trả ra phải phản ánh đúng xác suất thật để quy tắc phân quyết `MATCH` / `UNCERTAIN` / `NO_MATCH` hoạt động đáng tin cậy.
3. **Định vị tính tin cậy (`Từ chối tối đa` vs `Khớp tối đa`):** xác định xem niềm tin của `Actor` phụ thuộc mạnh hơn vào việc *không bị làm phiền bởi kết quả khớp sai* (`Precision`) hay *không bỏ lỡ cơ hội* (`Recall`), và cơ chế nào cho phép `Actor` hoặc loại `Intent` điều chỉnh độ nhạy mà không làm hỏng chuẩn chung.

## 3. Đầu vào và đầu ra kỳ vọng

### 3.1. Đầu vào

- `Intent` cục bộ $I_A$ (đầy đủ ngữ cảnh tại `Agent` nhận).
- Ứng viên $I_B$ trong `Tập ứng viên` (ở mức thông tin đã được mở theo `Tiết lộ tăng dần`).
- Ngưỡng phân quyết hiện hành (`T_match`, `T_low`, `T_conf`) và giới hạn thời gian chấm một cặp (`5.000 ms`).

### 3.2. Đầu ra kỳ vọng

- Bản ghi `MatchResult` chuẩn hóa theo Mục 4.2 của [intent-matching-problem.md](intent-matching-problem.md) (`decision`, `score`, `direction_a_to_b`, `direction_b_to_a`, `confidence`, `veto_reason`).
- Kèm một giải thích ngắn gọn (nếu `decision` là `MATCH` hoặc `UNCERTAIN`) giúp `Actor` hiểu lý do khớp hoặc biết cần bổ sung câu hỏi gì trước khi xác nhận.

## 4. Các thách thức cốt lõi

1. **Suy luận thế giới thực và so sánh số học:** nhiều mô hình nhỏ (như lớp `System One` dưới `1 GB`) làm tốt phân loại đóng nhưng thường sai khi phải suy luận nhiều bước (*MacBook Air M2 có thuộc nhóm laptop nhẹ lập trình web không*) hoặc so sánh số (*18 triệu có nhỏ hơn 20 triệu không*).
2. **Thiếu thông tin ở vòng đầu của `Tiết lộ tăng dần`:** khi $I_B$ trên `Mạng Gossip` mới chỉ công khai phần tóm tắt, bộ chấm có thể chưa đủ dữ kiện để kết luận `MATCH` hay `NO_MATCH` mà phải rơi vào `UNCERTAIN` hoặc kích hoạt đối thoại xác minh 1-1 giữa hai `Agent`.
3. **Độ lệch chủ quan giữa các nhóm `Intent`:** một giao dịch mua bán cần `Ràng buộc cứng` chặt chẽ (ưu tiên `Precision`), trong khi tìm bạn cùng tư tưởng có biên độ mềm hơn (chấp nhận `Recall` cao hơn).
4. **Chi phí của sai số không đối xứng:** một lần báo `MATCH` sai (dương tính giả) làm `Actor` mất thời gian và mất niềm tin nhanh hơn nhiều so với một lần hệ thống im lặng (âm tính giả).

## 5. Câu hỏi mở cần giải quyết

1. Phần kiểm tra `Ràng buộc cứng` (so sánh số, giá, khu vực, thời gian) nên giao cho mô hình AI tự chấm hay bắt buộc tách ra thành lớp toán học/quy tắc tất định trước khi chấm ngữ nghĩa?
2. Ngưỡng năng lực tối thiểu của mô hình chấm cặp là ở đâu (Cross-Encoder, `System One` `0.8B`, `System One` `4B`, hay `LLM` nhỏ) để đạt yêu cầu trên cả 6 nhóm của `Golden Eval Set`?
3. Khi gặp trạng thái `UNCERTAIN`, hai `Agent` có được phép tự trao đổi 1–2 lượt hỏi đáp riêng tư trước khi làm phiền `Actor` không, và ranh giới tự chủ của `Agent` dừng ở đâu?
4. Tính tin cậy nên neo theo chiến lược mặc định **từ chối tối đa (`Reject-first`)** cho mọi `Intent`, hay cho phép `Actor` chọn chế độ (ví dụ *chặt* vs *rộng*)?

## 6. Điều kiện hoàn thành khi giải bài toán con này

Bài toán con 4 được coi là đã giải khi đội phát triển cung cấp được:

- Bản thiết kế cơ chế chấm hai chiều, cách tách hoặc gộp kiểm tra `Ràng buộc cứng`, và quy tắc xử lý `UNCERTAIN`.
- Kết quả thực nghiệm trên bộ `Golden Eval Set` (tối thiểu `60` cặp bị khóa tại Mục 10 của [intent-matching-problem.md](intent-matching-problem.md)) đạt đồng thời: `FPR <= 10%` trên nhóm 4, 5, 6; `F1 >= 0.85`; độ trễ trung bình `<= 1.000 ms/cặp`; và báo cáo đo độ hiệu chỉnh xác suất (`Brier Score` hoặc `ECE`) cho `confidence`.
