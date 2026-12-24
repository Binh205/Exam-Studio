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

- [ ] Thêm **Tải bộ mẫu AI** cạnh **Nạp JSON** trong Ngân hàng. Xuất prompt, JSON mẫu và hướng dẫn từ [bộ mẫu của dự án](docs/ai-chat/HUONG-DAN.md). Kiểm tra gói xuất offline và nạp thử JSON mẫu.
- [ ] Xây dựng Thư viện local theo môn và nhiều chủ đề. Cho thêm PDF, TXT, Markdown, ảnh và tài liệu khác, sao chép hoặc liên kết file, tìm/lọc và mở bằng ứng dụng mặc định. Quản lý danh mục môn/chủ đề trong Ngân hàng.
- [ ] Hoàn thiện đổi thư mục lưu, xử lý file mất, thùng rác và sao lưu/khôi phục có file. Nghiệm thu đổi tên, gộp, xóa môn/chủ đề với dữ liệu đã có.
- [ ] Thêm **Chuẩn bị cho AI** trong Thư viện để chọn file, điền môn/chủ đề vào prompt, sao chép prompt và mở vị trí tài liệu. Người dùng gửi qua AI chat đang dùng rồi nạp JSON bằng luồng hiện tại.
- [ ] Đánh giá trình xem PDF, OCR và tìm kiếm toàn văn sau khi thư viện hoạt động ổn định.
- [ ] **Đa nhiệm nhiều cửa sổ nổi (Floating Draggable & Resizable Dialogs)**: Cho phép mở **cùng lúc nhiều hộp thoại** (ví dụ: vừa mở **Sơ đồ cây (Mind Map)** vừa mở **Tài liệu học tập**), hỗ trợ **kéo thả di chuyển** (drag) và **kéo chỉnh kích thước tự do** (resize) theo bố cục người dùng tự sắp xếp (không ép chia khung cố định kiểu Snap Layout / `Win + Z`), cho phép vừa đối chiếu Mind Map vừa đọc/chỉnh sửa trực tiếp cả tài liệu lẫn sơ đồ cây khi ôn tập.

Chi tiết trong [thiết kế Thư viện và AI chat](docs/DOCUMENT_LIBRARY_AND_AI_PLAN.md).

## P4 — Ghi chú & Vẽ nháp trực tiếp theo từng câu hỏi (Per-Question Noting & Drawing)

Kiến trúc đề xuất (tối ưu cho stack Vanilla TypeScript + Vite + Tauri, giữ bundle nhẹ và hỗ trợ tiếng Việt mượt):
- **Mô hình Hybrid**:
  - **Lớp vẽ nét (Ink Layer)**: SVG + thư viện `perfect-freehand` (~3.5 KB gzip, 0 dependency) để tạo nét bút thanh đậm mượt như Apple Notes / GoodNotes trên iPad (hỗ trợ cả chuột và bút cảm ứng/stylus qua `PointerEvent.pressure`).
  - **Lớp chữ (Textbox Layer)**: HTML DOM nổi (`contenteditable`) đặt trên lớp vẽ để gõ tiếng Việt (Telex/VNI) chuẩn 100%, hỗ trợ native in đậm/nghiêng/gạch dưới, copy/paste và không vỡ nét khi zoom.
  - **Tọa độ tương đối**: Lưu tọa độ theo tỷ lệ chuẩn hóa so với khung chứa để giữ vị trí bám sát khi kéo thanh chia cột đề chung, đóng/mở sidebar tiến độ hoặc đổi cỡ chữ `A− / A+`.

- [ ] **Phase 1 — MVP trong Phòng làm bài & Xem lại**:
  - Thêm nút **Ghi chú** trên thanh công cụ câu hỏi (mở/khóa chế độ noting; khi khóa vẫn thấy ghi chú nhưng click chọn đáp án bình thường) + nút con mắt ẩn/hiện nhanh.
  - Floating Toolbar nhỏ gọn (có thể kéo di chuyển): **Chọn/Di chuyển**, **Bút bi (Pen)** 3 độ dày, **Bút dạ quang (Highlighter)** bán trong suốt, **Tẩy theo nét (Stroke Eraser)**, **Textbox**, **Undo / Redo** (`Ctrl+Z` / `Ctrl+Y`), **Xóa sạch trang**.
  - Textbox hỗ trợ **B / I / U**, chọn cỡ chữ, 6–7 màu chuẩn tương phản tốt cho Light/Dark mode; **tự động nhớ cỡ chữ, màu chữ và nét bút lần gần nhất**; tự tạm tắt phím tắt `1–9` và `← →` khi đang gõ.
  - Hỗ trợ **nhiều trang cho từng câu**: Trang 0 (ghi trực tiếp lên đề) + nút `+` thêm các **trang nháp riêng** (`Nháp 1`, `Nháp 2`, …).
  - Với **câu hỏi nhóm**: ghi chú trên **Đề bài chung (cột trái)** đi theo xuyên suốt cả nhóm; ghi chú trên câu hỏi (cột phải) và các trang nháp đi theo từng câu con.
  - Lưu tự động vector JSON vào bài làm (`Attempt`) để giữ nguyên khi lưu thoát hoặc xem lại kết quả.
- [ ] **Phase 2 — Nâng cao**:
  - Vẽ đường thẳng / mũi tên (giữ `Shift` hoặc công cụ Arrow) để trace con trỏ/tham chiếu.
  - Tùy chọn nền giấy nháp: Trắng trơn / Chấm bi (dot grid) / Ô ly nhẹ.
  - Tùy chọn ghim ghi chú gắn vào câu hỏi gốc trong Ngân hàng (Study Note) để giữ lại cho các lần ôn sau.
- **Chủ đích không làm** (giữ trải nghiệm gọn nhẹ khi thi): Không dùng bảng màu RGB phức tạp, không làm raster/pixel eraser, không làm quản lý layer hay chèn hình/shape phức tạp.

## Ý tưởng đã cân nhắc (tạm không làm)

Các ý tưởng khả thi về mặt kỹ thuật nhưng chưa phù hợp với trải nghiệm gọn gàng hiện tại nên tạm không triển khai:

- **Lọc khoảng thời gian (*Mọi lúc / 7 / 30 / 90 ngày*) trong Lịch sử làm bài**: Có thể làm dễ dàng, nhưng trùng lặp với bộ lọc khoảng thời gian trên Dashboard và làm thanh công cụ Lịch sử bị rối; tạm giữ gọn với lọc *Môn học*, *Chế độ* và *Sắp xếp*.
- **Chip lọc nhanh *"Có câu sai"* trong Lịch sử làm bài**: Không thực sự tự nhiên trong ngữ cảnh xem lịch sử tổng quan (người dùng vẫn có thể luyện lại câu sai trực tiếp trong trang xem lại bài).
