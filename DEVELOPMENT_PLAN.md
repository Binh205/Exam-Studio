# Exam Studio — Kế hoạch phát triển

Danh sách việc còn mở. Kết quả đã hoàn thành được ghi trong [CHANGELOG.md](CHANGELOG.md).

## P0 — Bảo vệ dữ liệu (tạm hoãn)

- [ ] Nghiệm thu nâng cấp và khôi phục với bản sao SQLite có môn, câu hỏi, lịch sử và bài đang làm. So sánh dữ liệu trước và sau khi nâng cấp, kiểm tra cả thư mục mặc định lẫn thư mục tùy chỉnh.
- [ ] Thêm màn hình phục hồi khi thư mục dữ liệu đã chọn bị mất, ổ đĩa tháo ra hoặc không còn quyền đọc. Cho thử lại, trỏ đến SQLite đã có hoặc khôi phục từ bản sao lưu. Tránh tạo kho rỗng rồi dùng kho đó thay cho kho hiện tại.
- [ ] Tạo điểm khôi phục trước khi ghi đè ngân hàng hoặc khôi phục toàn bộ dữ liệu. Có cách quay về bản trước và giới hạn số bản giữ lại. Kiểm tra rằng file sao lưu do app xuất có thể nhập lại, kể cả ngân hàng lớn có nhiều ảnh.

## P1 — Đề giấy và kết quả

- [ ] Bổ sung xuất PDF và in cho màn hình xem trước A4 hiện có. Dùng lại bản nháp và nội dung đã chọn (đề, đáp án hoặc lời giải) để giữ nguyên thứ tự câu và số liệu.
- [ ] Lưu đề sau khi ghi PDF thành công hoặc hệ điều hành nhận lệnh in. Khi in lỗi hoặc bị hủy, giữ bản nháp để người dùng thử lại. Khi đóng bản xem trước chưa xuất, bỏ bản nháp.
- [ ] Kiểm tra bố cục offline với nội dung dài, dấu tiếng Việt, công thức, code và ảnh. Nghiệm thu trên Windows trước.
- [ ] Sau khi xuất đề ổn định, cho nhập kết quả đề giấy theo mã đề và tách nguồn **Đề giấy** trong Dashboard. Chỉ tính tỷ lệ đúng theo chủ đề khi kết quả có dữ liệu đến từng câu.

## P2 — Phát hành Ubuntu và macOS

- [ ] Hoàn tất nghiệm thu `.deb` trên Ubuntu Desktop 24.04 x64 sạch: Wayland/X11, nạp JSON, câu động, lịch sử, đổi thư mục SQLite, sao lưu/khôi phục, nâng cấp và gỡ/cài lại với dữ liệu đã có. Tách kết quả WSL/headless khỏi nghiệm thu desktop thật.
- [ ] Chạy workflow native macOS cho Intel và Apple Silicon; nghiệm thu DMG trên máy thật (macOS 13+), kể cả lần mở đầu qua Gatekeeper với file tải qua trình duyệt. Ưu tiên chia sẻ nhóm bằng DMG ad hoc, không đăng App Store. Developer ID/notarization là tùy chọn sau để giảm thao tác xác nhận cho người nhận.
- [ ] Sau nghiệm thu, đăng gói và checksum lên GitHub Releases. Ubuntu/macOS hiện nâng cấp thủ công; đánh giá updater riêng sau, không dùng `.deb` làm artifact Tauri updater.

## P3 — Thư viện tài liệu và AI chat

- [ ] Đánh giá trình xem PDF, OCR và tìm kiếm toàn văn sau khi thư viện hoạt động ổn định.
- [ ] **Đa nhiệm nhiều cửa sổ nổi (Floating Draggable & Resizable Dialogs)**: Cho phép mở **cùng lúc nhiều hộp thoại** (ví dụ: vừa mở **Sơ đồ cây (Mind Map)** vừa mở **Tài liệu học tập**), hỗ trợ **kéo thả di chuyển** (drag) và **kéo chỉnh kích thước tự do** (resize) theo bố cục người dùng tự sắp xếp (không ép chia khung cố định kiểu Snap Layout / `Win + Z`), cho phép vừa đối chiếu Mind Map vừa đọc/chỉnh sửa trực tiếp cả tài liệu lẫn sơ đồ cây khi ôn tập.

Chi tiết trong [thiết kế Thư viện và AI chat](docs/DOCUMENT_LIBRARY_AND_AI_PLAN.md).

## P4 — Ghi chú & Vẽ nháp trực tiếp theo từng câu hỏi (mở rộng tiếp)

Các tính năng nền tảng (overlay toàn màn hình làm bài, khóa bố cục & transition `0.5s`, thanh công cụ nổi nhớ vị trí/thu gọn `H`, Textbox, 3 ngòi bút `perfect-freehand`, 6 hình khối gồm đường cong/mũi tên cong, gắn kết thông minh kiểu Draw.io, tẩy theo nét, Undo/Redo, bảng màu RGB/HEX/HSL) đã hoàn thành ở `v0.6.3`. Các mục còn mở:

- [ ] **Nhiều trang nháp riêng cho từng câu** (`Đề bài` | `Nháp 1` | `Nháp 2` | `+`): cho phép mở thêm các trang nháp độc lập ngay trong từng câu khi cần không gian rộng để vẽ sơ đồ, bảng biến thiên hoặc tính toán dài.
- [ ] **Tùy chọn nền giấy nháp** cho các trang nháp riêng: Trắng trơn / Chấm bi (dot grid) / Ô ly nhẹ.
- [ ] **Ghim ghi chú vào Ngân hàng (Study Note — tùy chọn)**: cho phép người dùng chủ động đánh dấu giữ lại một số ghi chú quan trọng gắn với câu hỏi gốc thay vì giải phóng toàn bộ sau khi nộp bài.

## Ý tưởng đã cân nhắc (tạm không làm)

Các ý tưởng khả thi về mặt kỹ thuật nhưng chưa phù hợp với trải nghiệm gọn gàng hiện tại nên tạm không triển khai:

- **Lọc khoảng thời gian (*Mọi lúc / 7 / 30 / 90 ngày*) trong Lịch sử làm bài**: Có thể làm dễ dàng, nhưng trùng lặp với bộ lọc khoảng thời gian trên Dashboard và làm thanh công cụ Lịch sử bị rối; tạm giữ gọn với lọc *Môn học*, *Chế độ* và *Sắp xếp*.
- **Chip lọc nhanh *"Có câu sai"* trong Lịch sử làm bài**: Không thực sự tự nhiên trong ngữ cảnh xem lịch sử tổng quan (người dùng vẫn có thể luyện lại câu sai trực tiếp trong trang xem lại bài).
