# Exam Studio — Kế hoạch phát triển

Cập nhật: 09/12/2026. Tài liệu này chỉ liệt kê các hạng mục còn mở sau khi hoàn tất chuyển ứng dụng desktop sang Tauri/Rust và triển khai các cải tiến Ngân hàng câu hỏi. Các ý tưởng dưới đây chưa được chốt phạm vi; ưu tiên sẽ được xác định trước khi bắt đầu từng hạng mục.

## Ưu tiên 1 — Hoàn thiện phát hành đa nền tảng

- Đóng gói và xác minh bản Windows x64 hiện tại, gồm cài đặt, khởi chạy, lưu dữ liệu và nâng cấp mà vẫn giữ SQLite.
- Thiết lập quy trình build/release lặp lại được cho Windows và Ubuntu; ghi rõ dependencies, lệnh build và đầu ra.
- Xác minh trải nghiệm cài mới, cập nhật phiên bản và khôi phục dữ liệu trên từng nền tảng.
- Chỉ mở rộng sang macOS sau khi Windows và Ubuntu ổn định.

## Ưu tiên 2 — Xuất đề giấy và in

- Tạo bản nháp đề độc lập trong bộ nhớ để xem trước trước khi lưu.
- Có preview A4, chuyển trang, thu phóng, chọn in câu hỏi/đáp án/lời giải và tải PDF.
- Hỗ trợ hộp thoại in của hệ điều hành, giữ bản nháp nếu người dùng hủy hoặc thao tác thất bại.
- Chỉ lưu đề sau khi PDF được ghi thành công hoặc hệ điều hành nhận lệnh in.
- Kiểm tra phân trang, font tiếng Việt, công thức, code và ảnh khi chạy offline.

## Ưu tiên 3 — Kết quả đề giấy trong Dashboard

- Cân nhắc nhập kết quả đề giấy để đưa vào thống kê, có bộ lọc theo nguồn kết quả.

## Ưu tiên 4 — Tích hợp AI và tạo ngân hàng JSON

- Hỗ trợ cấu hình API tương thích OpenAI và Google Gemini, lưu cấu hình an toàn và cho phép kiểm tra kết nối.
- Tạo câu hỏi từ hướng dẫn và tài liệu người dùng cung cấp; cho xem trước, xác thực schema và chọn môn/chủ đề trước khi nhập.
- Báo rõ lỗi mạng, xác thực, giới hạn API và JSON sai định dạng; không nhập dữ liệu không hợp lệ.
- Xác định giới hạn loại/kích thước tài liệu đầu vào và bảo đảm luồng xử lý có hướng dẫn khi dùng offline.

## Ưu tiên 5 — Thư viện tài liệu theo môn

- Cho phép đính kèm nhiều tài liệu vào môn học, hiển thị danh sách và mở bằng ứng dụng mặc định.
- Chốt cách lưu: sao chép file vào thư mục dữ liệu ứng dụng hay tham chiếu đường dẫn gốc; thể hiện rõ khả năng chuyển máy và sao lưu.
- Định nghĩa hành vi khi đổi tên, gộp hoặc xóa môn; xử lý file đã bị di chuyển hoặc xóa.
- Giới hạn loại và dung lượng file, kiểm tra sao lưu/khôi phục và tránh làm hỏng dữ liệu SQLite khi thao tác file lỗi.

## Quy tắc cập nhật kế hoạch

- Chỉ giữ ở đây công việc chưa hoàn thành hoặc chưa được xác minh trên bản desktop Tauri.
- Khi bắt đầu hạng mục, chốt phạm vi và tiêu chí nghiệm thu cụ thể.
- Khi hoàn tất, xóa hạng mục khỏi danh sách mở; ghi kết quả ngắn trong lịch sử phát hành hoặc tài liệu phù hợp.
