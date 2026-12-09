# Exam Studio — Kế hoạch phát triển

Cập nhật ngày 10/12/2026. Kế hoạch bắt đầu từ bản Windows x64 0.4.2 và chỉ giữ các việc còn mở.

## P0 — Bảo vệ dữ liệu (tạm hoãn)

- [ ] Nghiệm thu nâng cấp và khôi phục với bản sao SQLite có môn, câu hỏi, lịch sử và bài đang làm. So sánh dữ liệu trước và sau khi nâng cấp, kiểm tra cả thư mục mặc định lẫn thư mục tùy chỉnh.
- [ ] Thêm màn hình phục hồi khi thư mục dữ liệu đã chọn bị mất, ổ đĩa tháo ra hoặc không còn quyền đọc. Cho thử lại, trỏ đến SQLite đã có hoặc khôi phục từ bản sao lưu. Tránh tạo kho rỗng rồi dùng kho đó thay cho kho hiện tại.
- [ ] Tạo điểm khôi phục trước khi ghi đè ngân hàng hoặc khôi phục toàn bộ dữ liệu. Có cách quay về bản trước và giới hạn số bản giữ lại. Kiểm tra rằng file sao lưu do app xuất có thể nhập lại, kể cả ngân hàng lớn có nhiều ảnh.

## P1 — Đề giấy và kết quả

- [ ] Tạo bản nháp độc lập để xem trước, giữ nguyên câu hỏi và số liệu giữa bản xem, bản PDF và bản in. Hỗ trợ A4, chuyển trang, thu phóng và chọn xuất đề, đáp án hoặc lời giải.
- [ ] Lưu đề sau khi ghi PDF thành công hoặc hệ điều hành nhận lệnh in. Khi in lỗi hoặc bị hủy, giữ bản nháp để người dùng thử lại. Khi đóng bản xem trước chưa xuất, bỏ bản nháp.
- [ ] Kiểm tra bố cục offline với nội dung dài, dấu tiếng Việt, công thức, code và ảnh. Nghiệm thu trên Windows trước.
- [ ] Sau khi xuất đề ổn định, cho nhập kết quả đề giấy theo mã đề và tách nguồn **Đề giấy** trong Dashboard. Chỉ tính tỷ lệ đúng theo chủ đề khi kết quả có dữ liệu đến từng câu.

## P2 — Phát hành Ubuntu, sau đó đánh giá macOS

- [ ] Nghiệm thu gói `.deb` trên bản Ubuntu mục tiêu. Ghi rõ môi trường build, phụ thuộc và cách cài, gỡ, nâng cấp, sao lưu và phục hồi. Kiểm tra nơi lưu SQLite và khả năng đổi thư mục.
- [ ] Sau khi Windows và Ubuntu ổn định, đánh giá nhu cầu phát hành macOS và nghiệm thu gói DMG trên máy thật.

## P3 — Tài liệu theo môn và hỗ trợ AI

- [ ] Thêm thư viện tài liệu theo môn. Cho đính kèm, mở bằng ứng dụng mặc định và xử lý file đã đổi chỗ. Chốt cách sao lưu khi sao chép file vào thư mục app hoặc lưu tham chiếu. Định nghĩa hành vi khi đổi tên, gộp hoặc xóa môn.
- [ ] Thử luồng AI có bước duyệt. Cho chọn tài liệu và phần nội dung sẽ gửi, dùng API tương thích OpenAI hoặc Google Gemini, lưu khóa an toàn và kiểm tra kết nối. Xác thực JSON bằng bộ nhập hiện có, xem trước câu hỏi và chọn môn, chủ đề trước khi lưu.
- [ ] Chốt giới hạn đầu vào và xử lý lỗi mạng, xác thực, giới hạn API hoặc JSON sai. Giữ luồng tạo và nhập câu hỏi thủ công dùng được khi offline.

## Cách cập nhật kế hoạch

- Chốt tiêu chí nghiệm thu khi bắt đầu từng mục. Xóa mục đã hoàn tất và ghi kết quả trong ghi chú phát hành khi cần.
- Tiếp tục từ nhóm Đề giấy và kết quả. Xem lại nhóm bảo vệ dữ liệu khi quay lại công việc phát hành.
