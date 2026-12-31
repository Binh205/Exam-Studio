# Exam Studio — Ghi chú thay đổi

## 31/12/2026 — Exam Studio 0.6.5: Sửa lỗi chồng 2 scrollbar trong khối Code & lệch cột số dòng ở Ngân hàng

- **Loại bỏ thanh cuộn dọc lồng nhau bên trong khối Code** (`src/style.css`):
  - Chuyển `.code-body` sang `align-items: flex-start` + `overflow-x: hidden` và đặt rõ `overflow-y: hidden` cho `.code-source` (cả ở câu đơn lẫn đề bài chung của nhóm `.bank-group-passage .code-body`).
  - Khắc phục tình trạng trình duyệt tự suy `overflow-y: auto` trên `.code-source` gây chồng 2 thanh scrollbar dọc song song và lệch cột số dòng (`.code-gutter`) khi cuộn code dài trong Ngân hàng.

## 31/12/2026 — Exam Studio 0.6.4: Lưu cặp đã bỏ qua khi Rà trùng, Sửa lệch vị trí Ghi chú & Sửa Navbar phòng thi Dark Mode

- **Lưu vĩnh viễn các cặp câu hỏi đã xác nhận "Không trùng (Bỏ qua)" khi Rà trùng** (`src/main.ts`, `src/types.ts`):
  - Lưu danh sách cặp đã bỏ qua vào `preferences.ignoredDuplicatePairs` để nút `Rà trùng (N)` giảm số ngay lập tức sau khi bấm **Không trùng (Bỏ qua)** và không báo lại các cặp đã xác nhận không trùng trong các lần rà sau.
- **Sửa lỗi nét vẽ, hình khối và textbox bị tụt xuống khi mở hộp Giải thích** (`src/notes.ts`, `src/types.ts`):
  - Chuyển trục dọc `Y` của dữ liệu ghi chú sang lưu bằng pixel tuyệt đối tính từ mép trên trang (`yUnit: 'px'`) thay vì tỷ lệ `%` tổng chiều cao trang, kèm tự động chuyển đổi cho các ghi chú cũ đang mở. Khi chọn đáp án làm bung hộp Giải thích ở phía dưới, mọi nét gạch `X`, mũi tên, hình khối và textbox phía trên đều đứng yên chính xác từng pixel.
- **Sửa lỗi dải blur ngang Dark Mode & thanh Navbar phòng thi đè lên nội dung khi cuộn** (`src/style.css`):
  - Giới hạn `backdrop-filter: blur(12px)` ở Dark Mode chỉ áp dụng cho thanh header đầy đủ (`:not(.is-scrolled):not([data-exam-view])`) và tắt blur trên khung `<header>` ngoài viên pill để loại bỏ dải mờ ngang cắt qua đầu câu hỏi.
  - Chuyển `.app-header[data-exam-view]` từ `position: fixed` sang `position: relative` (với `padding-top: 12px` cho `.exam-main`) để thanh pill không bao giờ che mất `Câu X / N`, `Ghi chú`, `Báo lỗi` hay `Đề bài chung` khi cuộn trang.

## 24/12/2026 — Exam Studio 0.6.3: Báo lỗi câu hỏi, Đánh số dòng Code, Navbar Pill phòng thi & Ghi chú / Vẽ nháp trực tiếp theo câu hỏi

- **Báo lỗi câu hỏi & Danh sách "Câu bị báo lỗi" mở Workspace sửa trực tiếp** (`src/main.ts`, `src/types.ts`, `src/style.css`):
  - Thêm nút **Báo lỗi** ngay trên thanh công cụ câu hỏi trong Phòng làm bài & Xem lại kết quả, mở hộp thoại nhỏ cho phép chọn nhanh loại lỗi (`Sai đề / code`, `Sai đáp án đúng`, `Sai giải thích`, `Lỗi hiển thị / công thức`) và nhập mô tả ngắn tùy chọn (có thể để trống và lưu ngay).
  - Thêm nút **Câu bị báo lỗi** kèm số lượng nổi bật ngay cạnh nút **Rà trùng** trong Ngân hàng, hiển thị danh sách câu chờ sửa (hỗ trợ cả Ngân hàng, Mã đề / ExamSet và Nhóm đề chung).
  - Bấm **Mở sửa** nhảy thẳng vào Question/Group Editor Workspace (tự focus đúng tab câu con bị báo lỗi), hiển thị banner ghi chú lỗi và tùy chọn tự động gỡ báo lỗi sau khi lưu.
- **Đánh số dòng cho mọi khối Code** (`src/content.ts`, `src/main.ts`, `src/style.css`):
  - Tự động hiển thị cột số dòng (`1, 2, 3, …`) bên trái cho toàn bộ khối code (`Code 1` / `Code 2`, đề bài chung, câu hỏi, giải thích, Ngân hàng), khớp 1:1 từng dòng, cố định khi cuộn ngang và `user-select: none` để nút **Sao chép** chỉ lấy code sạch.
- **Tối giản Phòng làm bài với Floating Glass Pill Navbar & Căn chỉnh Dashboard** (`src/main.ts`, `src/style.css`):
  - Gom `[ Logo | Lưu và thoát | ⏱ Đồng hồ | ⚙ Cài đặt ]` vào thanh pill kính mờ nổi ở trên cùng, bỏ Nhật ký lỗi & dòng tiêu đề thừa trong phòng thi; chuyển tên đề và nhãn `Luyện tập / Thi thử` lên đầu thanh **Tiến độ làm bài** bên phải.
  - Sửa khoảng cách dưới cho thanh `.resume-banner.is-compact` (`margin-bottom: 16px`) để không bị dính sát vào khung bộ lọc trên Dashboard.
- **Ghi chú & Vẽ nháp trực tiếp toàn màn hình làm bài (Per-Question Noting — Phase 1 & 2)** (`src/notes.ts`, `src/types.ts`, `src/main.ts`, `src/style.css`):
  - Vùng ghi chú phủ toàn màn hình làm bài (dừng gọn tại mép trái thanh Tiến độ), lưu tạm theo bài đang làm (`data.active`) và tự giải phóng bộ nhớ khi nộp bài hoặc bỏ bài.
  - **Khóa bố cục chặt + Transition `0.5s` khôi phục bố cục đã lưu**: khi mở hoặc hiện ghi chú sẽ khóa thanh tiến độ, đề chung, kéo chia cột và `A− / A+`; khi quay lại câu có ghi chú ở bố cục khác sẽ lướt mượt `0.5s` về đúng trạng thái đã lưu trước khi hiện ghi chú.
  - **Thanh công cụ nổi thông minh**: nhớ vị trí kéo thả gần nhất, nút thu gọn/mở rộng cố định 1 vị trí kèm phím tắt `H` + menu đổi nhanh công cụ dạng icon, popover tự lật hướng lên/xuống, stepper chỉnh cỡ chữ `[ − | 14 | + ]`, 4 màu gần nhất + bảng chọn màu HSV căn giữa hỗ trợ **RGB / HEX / HSL & Eyedropper**.
  - **Đầy đủ công cụ nháp**: Textbox tiếng Việt (`B / I / U`), 3 ngòi bút (`Bút bi`, `Bút chì`, `Dạ quang` dùng `perfect-freehand`, nhớ riêng màu & độ đậm từng ngòi), 6 hình khối cơ bản (gồm **Đường cong** & **Mũi tên cong** có tay cầm uốn cong, chọn/sửa/xóa được), **gắn kết thông minh kiểu Draw.io** giữa Textbox và mũi tên/đường cong, **Tẩy theo nét** và **Undo / Redo (`Ctrl+Z / Ctrl+Y`)**.

## 22/12/2026 — Exam Studio 0.6.2: Giữ vị trí cuộn danh sách câu hỏi trong Phòng làm bài & Bỏ lồng scrollbar cho mô tả đề nhóm

- **Giữ nguyên vị trí cuộn khi chọn câu trong Phòng làm bài & Xem lại** (`src/main.ts`):
  - Lưu và khôi phục `scrollTop` của thanh tiến độ (`.palette-drawer`) và lưới câu hỏi (`.question-palette`) qua mỗi lần `render()` trong cùng phòng làm bài, tránh bị giật ngược về Câu 1 khi bấm chọn câu ở phía dưới đề dài.
  - Khi bấm chọn câu trực tiếp từ danh sách bên phải (`fromPalette`), không ép `window.scrollTo(0, 0)` gây giật toàn trang; chỉ tự cuộn khung câu hỏi lên đầu thẻ và đưa ô `.palette-item.current` vào vùng nhìn thấy (`block: 'nearest'`) khi chuyển câu bằng nút **Câu trước / Câu tiếp** hoặc phím mũi tên.
- **Loại bỏ lồng scrollbar trong khung mô tả chung của câu hỏi nhóm ở Ngân hàng** (`src/style.css`):
  - Chuyển `.bank-group-passage` sang `display: flex; flex-direction: column; gap: 8px;` (bỏ `max-height: 220px; overflow: auto;`) để khung mô tả tự giãn chứa đủ nội dung chữ, trong khi khối code (`.bank-group-passage .code-block pre`) vẫn giữ gọn `max-height: 180px; overflow: auto;` cuộn độc lập bên trong.
- **Sửa chế độ Ghi đè (Replace) trong My Shelf / Study Pack** (`src/main.ts`, `src/packWorkspace.ts`):
  - Đổi tên rõ nghĩa thành **Ghi đè dữ liệu môn** và đảm bảo khi chọn Ghi đè sẽ xóa sạch dữ liệu cũ của đúng các mục đang được tích chọn trong môn đích trước khi nạp mới: Chủ đề & Ngân hàng câu hỏi (`subject.topics`, `subject.questions`), Đề mẫu (`examSets`), Ma trận đề mẫu (`examPresets`), và Tài liệu + Mindmap (`deleteLibraryDocumentsForever`) — khắc phục tình trạng chỉ chèn thêm gây trùng lặp.
- **Khắc phục báo trùng giả giữa các câu con cùng một Câu hỏi nhóm** (`src/duplicates.ts`):
  - Không áp dụng so sánh tương đồng mờ (Dice similarity) cho hai câu con thuộc cùng một `group.id` (vì chúng dùng chung đoạn đề lớn dài và có cấu trúc câu hỏi song song như *"chỗ trống (1)"* vs *"chỗ trống (2)"*), trong khi vẫn giữ nguyên phát hiện trùng tuyệt đối (`exact`/`stem`).

## 20/12/2026 — Exam Studio 0.6.1: Floating Glass Pill Navbar, Chuyển trang trượt ngang đồng bộ, Cuộn mượt phân trang & README mới

- **Navbar kính mờ nổi tự thu gọn (Floating Glass Pill)** (`src/main.ts`, `src/style.css`):
  - Khi cuộn trang xuống, thanh điều hướng co mượt `0.5s` từ hai mép vào giữa thành viên thuốc kính mờ (`backdrop-filter: blur(18px)`) chỉ hiển thị **Logo biểu tượng + Icon** (có tooltip tên tab khi hover); khi cuộn lên đầu trang sẽ bung mượt từ giữa ra thanh navbar đầy đủ.
  - Giữ nguyên `<header>` trong DOM khi chuyển tab và bổ sung viên thuốc active `.nav-pill-bg` trượt mượt ngang giữa các nút điều hướng (hoạt động cả ở dạng đầy đủ lẫn Glass Pill, hỗ trợ cả Light & Dark Mode).
- **Chuyển trang trượt ngang theo hướng nút bấm & Cuộn mượt khi đổi trang phân trang**:
  - Khi chuyển qua lại giữa các trang chính trên Navbar, nội dung trang mới trượt ngang từ phải hoặc trái đồng bộ với hướng trượt của nút active (`0.5s cubic-bezier(0.22, 1, 0.36, 1)`).
  - Nút phân trang `‹ Trước` / `Sau ›` (Ngân hàng & Lịch sử) và bấm Logo về trang chủ đều cuộn mượt (`behavior: 'smooth'`) lên đầu trang giống nút `^`.
- **Làm mới `README.md` cho cộng đồng**:
  - Bổ sung header logo tự thích ứng Light/Dark Mode trên GitHub, bộ badge tự cập nhật phiên bản mới nhất & tổng lượt tải về, tóm tắt hệ tính năng đến `v0.6.x`, hướng dẫn tạo học liệu bằng AI qua **My Shelf** và hướng dẫn build / đóng góp mã nguồn.

## 20/12/2026 — Exam Studio 0.6.0: My Shelf (Study Pack v1), Thiết kế lại Tạo đề & Barem mẫu, Workspace soạn câu hỏi Rich-Text thống nhất, Error Log & Chuẩn hóa UI toàn app

- **Chuẩn gói học liệu duy nhất `Exam Studio Study Pack v1` & My Shelf Workspace** (`src/studyPack.ts`, `src/packWorkspace.ts`, `tests/study-pack.test.ts`):
  - **1 cổng Nhập / Xuất duy nhất (`My Shelf`)** với icon kệ sách mới thay thế toàn bộ các nút nhập/xuất lẻ tẻ cũ (`Xuất ZIP`, `Nạp đề`, `Tài liệu`); tab `Nạp tài liệu` nhận cả gói `.zip` trọn bộ lẫn file `.json` đơn lẻ (ngân hàng, backup môn, đề mẫu, mindmap).
  - **Kiểm thử chặt (Strict Validator) & Log sửa lỗi cho AI**: Tự kiểm tra `manifest.json`, cú pháp JSON, schema câu hỏi (đáp án `0-based`, ảnh `images/`), mã đề, ma trận đề và cấu trúc cây Mindmap. Khi có lỗi sẽ **chặn nạp**, hiển thị danh sách lỗi kèm đề xuất sửa và nút **Copy log lỗi cho AI sửa** / **Tải log (`.md`)**.
  - **Tương thích ngược thông minh (Legacy Auto-Adapter)**: Tự nhận diện gói cũ chưa có `manifest.json` (`*-backup.json` + `chapters/01-*.md` + `mindmaps/Chương-01--*--mindmap.json`), tự ghép cặp tài liệu ↔ mindmap và trích xuất Topic từ metadata Markdown.
  - **Chống nạp nhầm môn (Subject Mismatch Guard)**: Mặc định chọn Tạo môn mới khi tên môn không khớp; cảnh báo và yêu cầu xác nhận nếu gộp vào môn khác tên.
  - **Hoàn tác & Chuyển môn hàng loạt**: Bổ sung **Hoàn tác đợt nạp này**, nút **Chuyển môn** cho nhiều tài liệu đã chọn (giữ Mindmap & Chủ đề) trong Tài liệu và **Chuyển môn cho chủ đề đã chọn** trong Ngân hàng.
  - **Xuất gói chọn lọc chi tiết (`Xuất tài liệu`) & Tab `Mẫu`**: Lưới 6 ô thành phần 3×2 kèm bảng tích chọn chi tiết từng Chủ đề / Mã đề / Ma trận / Tài liệu / Mindmap (giữ nguyên vị trí cuộn khi tích); tab `Mẫu` cho tải gói mẫu `.zip` chuẩn và tạo AI Prompt theo phạm vi.
- **Thiết kế lại toàn diện trang Tạo đề & Trình chỉnh sửa Barem mẫu** (`src/main.ts`, `src/presets.ts`, `src/style.css`):
  - Bố cục gọn vừa khung hình ở tỷ lệ `100%` (`Ctrl+0`), cố định footer đáy và thanh `resume-banner` 1 dòng: bước 1 chọn môn 1 hàng, bước 2 gồm 4 tab rõ ràng (**Tạo nhanh** | **Phân bố chủ đề** | **Barem mẫu** | **Mã đề**), bước 3 thiết lập 2 cột gọn kèm ô `Thời gian [45] (phút)` và nút `∞` cỡ lớn.
  - Ô chọn nhanh Barem đồng bộ vị trí trên cả 2 tab **Tạo nhanh** và **Phân bố chủ đề**; trình **Chỉnh sửa Barem mẫu** đầy đủ (tên, chế độ, thời gian, tối đa 60 dòng phân bố) và hộp thoại **Xem chi tiết Barem** chỉ đọc với cụm nút icon chuẩn (`eye`, `editSquare`, `trash`).
- **Workspace soạn câu hỏi Rich-Text thống nhất (Câu hỏi đơn & Nhóm câu hỏi)** (`src/editor.ts`, `src/content.ts`, `src/main.ts`):
  - Gộp `+ Thêm nhóm` vào luồng **`+ Thêm câu hỏi`** trong 1 modal Rich-Text duy nhất dùng chung toàn bộ thanh định dạng `#rt-sidebar` (phông/cỡ chữ, màu sắc, khối code, chèn ảnh, công thức toán LaTeX) cho cả **Đề bài chung (Passage)**, **Câu hỏi con**, **Đáp án** và **Giải thích**.
  - Thanh chuyển chế độ **`Câu hỏi đơn | Nhóm câu hỏi`** ngay trên header modal mượt `0.5s`, dropdown gắn câu đơn vào nhóm có sẵn, và thanh pill chọn câu con (`Câu 1`, `Câu 2`…) gọn gàng kèm chấm trạng thái & `Xem trước` cả Đề chung lẫn Câu con.
- **Ngân hàng câu hỏi, Thư viện Tài liệu, Sơ đồ cây & Dialog chuẩn hóa**:
  - **Ngân hàng câu hỏi**: Bố cục 2 cột cố định Đáp án (trái) + Giải thích trượt mở `0.5s` (phải) không giật layout; icon ẩn/hiện đáp án chuẩn `eye` ↔ `eyeOff`; chuyển `+ Thêm câu hỏi` xuống thanh lọc cạnh nút icon-only hiện đáp án có tooltip hover.
  - **Thư viện Tài liệu**: Ẩn cụm tab `Tài liệu | Thùng rác` khi thùng rác trống (chỉ hiện nút nhỏ khi có file đã xóa tạm) và chuyển `+ Thêm tài liệu` xuống thanh lọc đồng bộ với Ngân hàng.
  - **Không gian Đọc/Sửa Tài liệu & Mind Map**: Gom toàn bộ nút điều khiển (`Zoom`, `Đọc/Sửa`, `Lưu thay đổi`, mở thư mục gốc, Toàn màn hình) lên 1 thanh tiêu đề duy nhất, bỏ footer thừa, sửa lỗi dính scrollbar khi Toàn màn hình; nâng cấp nút mở/thu toàn bộ cây Mind Map theo kiểu NotebookLM (`<>` ↔ `><`).
  - **Chọn môn học / Chọn chủ đề**: Chuẩn hóa dropdown sắp xếp, nút `+ Thêm môn` / `+ Thêm chủ đề`, icon `editSquare`, Single Scroll Container và khóa scrollbar nền (`overflow: hidden` + `scrollbar-gutter: auto`) khi mở bất kỳ dialog nào.
- **Hệ thống Icon tập trung (`src/icons.ts`), Error Log Workspace & Nút lên đầu trang**:
  - Tập trung toàn bộ icon SVG về `src/icons.ts` (bổ sung `shelf`, `eyeOff`, `errorLog`, `chevronUp`, bánh răng `settings` kiểu Windows/iOS, và minh họa hộp trống `emptyBoxIllustration`).
  - Chuyển nút thông báo góc trên phải thành **Error Log Workspace (`Nhật ký lỗi`)** có tab `Tất cả | Chưa xem`, tìm kiếm, sao chép toàn bộ log ra Markdown và trạng thái trống trực quan.
  - Thêm nút nổi **`^` lên đầu trang** trượt mượt `0.5s` cho các trang **Ngân hàng**, **Tài liệu** và **Lịch sử**; hỗ trợ nhấn `Enter` để lưu nhanh trong hộp thoại 1 ô nhập; chuẩn hóa thanh cuộn Floating Slim + Emerald và tỷ lệ hiển thị đồng nhất trên tất cả các trang (kể cả trang Góp ý & Phòng làm bài).

## 18/12/2026 — Exam Studio 0.5.9: Bộ câu hỏi nhóm (Đề lớn + nhiều câu con), UI Scale toàn app, Mind Map kiểu NotebookLM & Tô màu so sánh câu trùng

- **Bộ câu hỏi nhóm / Đề bài chung (Passage-based Questions)**:
  - Hỗ trợ `QuestionGroup` (`type: "group"` khi nạp JSON lồng nhau, tự trải phẳng có liên kết `group.id` & `order`), giữ các câu con nằm liền kề nhau theo thứ tự khi chọn đề và trộn đề (`selectQuestions`, `createAttempt`), bảo toàn ngữ cảnh đề lớn qua bản sao lưu và **Luyện lại câu sai**.
  - **Unified Split Card trong Phòng làm bài & Xem lại**: Cột trái (Đề bài chung) nền trầm dịu, cuộn độc lập và giữ nguyên vị trí cuộn khi chuyển giữa các câu con; có thanh kéo chỉnh chiều ngang (`col-resize`, lưu tự động) và nút tròn đóng/mở cố định 1 vị trí ở góc trên trái (xoay mượt `0.5s` giữa icon mục lục và `<`).
  - **Slide Drawer Tiến độ làm bài**: Thanh tiến độ trượt mượt `0.5s` từ mép phải với nút đóng/mở cố định 1 vị trí (`<` ↔ `>` xoay 180°), cố định thanh Navbar trên cùng (`position: fixed`) chống hở khi cuộn/overscroll, đưa đồng hồ đếm ngược lên Navbar, và gom cụm câu nhóm responsive tự xuống dòng.
  - **Ngân hàng câu hỏi & Soạn nhóm**: Gom câu cùng nhóm thành 1 card `Nhóm · N câu` mở rộng được, bổ sung modal **+ Thêm / Sửa nhóm câu hỏi**, và đưa `passage`/`code` vào kiểm tra trùng lặp để tránh báo trùng nhầm.
- **Tỷ lệ hiển thị toàn ứng dụng (UI Scale) & Cài đặt 2 cột gọn gàng**:
  - Hỗ trợ chỉnh tỷ lệ hiển thị `75%–125%` (lưu bền vững trong `preferences.uiScale`), kèm phím tắt toàn ứng dụng `Ctrl +`, `Ctrl −`, `Ctrl 0`; bản Desktop Tauri dùng native WebView2 `set_zoom`.
  - Làm mới hộp thoại **Cài đặt và dữ liệu** dạng 2 cột rộng, chuyển chọn Sáng/Tối thành 2 nút icon Mặt trời/Mặt trăng, thanh Zoom dạng pill giống Microsoft Edge, và thu gọn toàn bộ ghi chú vào nút tròn `?` xổ mượt `0.5s`.
- **Sơ đồ tư duy (Mind Map) nâng cấp theo NotebookLM**:
  - Dời toàn bộ nút chức năng (*Chia sẻ/Xuất JSON, Chỉnh sửa, Toàn màn hình*) lên thanh tiêu đề cạnh nút `×` và bỏ thanh footer thừa.
  - Tự động điều hướng & focus camera mượt `0.5s` vào cụm **nút cha + các nút con** khi bấm mở/thu nhánh (`›` / `‹`), và thay hộp ghi chú đáy bằng **Floating Note Card** kính mờ nổi ở góc dưới-trái canvas kèm auto-focus khi click vào node.
- **Tô màu phần trùng & khác nhau khi Rà trùng lặp**:
  - Bổ sung nút **Tô phần trùng** trong hộp thoại so sánh 2 cột, dùng thuật toán LCS tô màu trực tiếp phần trùng nhau (vàng dịu) và phần khác nhau (hồng/đỏ nhẹ) trên thân câu, code, giải thích và từng đáp án (kể cả khi đảo thứ tự).
- **Đồng bộ Mục lục Tài liệu & Chuẩn hóa chuyển động `0.5s`**:
  - Gộp nút đóng/mở mục lục tài liệu về 1 nút tròn cố định góc trên trái; đồng bộ toàn bộ transition/animation trên ứng dụng về `0.5s` (`cubic-bezier(0.22, 1, 0.36, 1)`) và ghi quy tắc vào `AGENTS.md`.

## 16/12/2026 — Exam Studio 0.5.8: Mã đề luyện riêng (nhiều `.zip`), So sánh trùng lặp 2 cột, Trình xem ảnh Zoom/Pan, Dữ liệu mẫu & Logo mới

- **Mã đề luyện riêng (Exam Sets)**: Cho phép nạp cùng lúc một hoặc nhiều file `.json` / `.zip` (tự giải nén ảnh minh họa `images/` vào kho offline) thành các **Mã đề độc lập** ngay tại màn hình **Tạo đề → Mã đề** mà không tự trộn vào Ngân hàng câu hỏi chính; hỗ trợ luyện tập/thi thử trực tiếp và tùy chọn **+ Vào Ngân hàng** (tự lọc trùng `v1`/`v2`) bất cứ lúc nào.
- **So sánh & xử lý câu hỏi trùng lặp 2 cột (Compare Workspace Dialog)**: Chuẩn hóa phát hiện trùng giữa bản cũ `v1` (`[code1]`) và Rich HTML `v2` (`<pre><code>`), hiển thị song song Câu Trái vs Câu Phải kèm nút Toàn màn hình và xác nhận 2 bước trước khi xóa; mở trực tiếp từ **Ngân hàng (`Rà trùng`)** hoặc ngay trong **Phòng Luyện tập (`Trùng lặp`)**, đồng thời chặn sinh 2 câu trùng vào cùng 1 đề.
- **Trình xem ảnh tương tác (Image Viewer)**: Nâng cấp hộp thoại xem ảnh cho cả Ảnh câu hỏi và Thư viện tài liệu với phóng to/thu nhỏ `50%–400%` (nút `+/-`, cuộn chuột, nhấp đúp `200%`), kéo thả di chuyển (pan), xoay 90° và Toàn màn hình.
- **Bộ dữ liệu mẫu khởi động lần đầu (`starterSeed`)**: Tự nạp 1 lần duy nhất cho người dùng mới tải app (gồm 1 môn mẫu 6 câu đủ dạng chữ/code/toán/ảnh/câu động, 1 Mã đề mẫu, 2 tài liệu mẫu `.md`/`.txt` kèm Sơ đồ cây Mind Map).
- **Cập nhật Logo & Tinh chỉnh hiển thị**: Đồng bộ bộ logo Sáng/Tối mới nhất vào `public/`, `dist/` và bản cài Windows `.exe`; gỡ giới hạn chiều rộng `340px` để hiển thị trọn vẹn tên đề thi dài.

## 15/12/2026 — Exam Studio 0.5.7: Sửa hướng thu gọn đường nối trong Sơ đồ cây (Mind Map)

- **Sửa lỗi animation thu gọn nhánh Mind Map**: Khi thu gọn nhánh con của một nút (ví dụ nút `2.2`), kiểm tra trực tiếp tọa độ nút cha trong `nextNodeMap` trước khi leo lên nút tổ tiên, đảm bảo toàn bộ đường nối Bezier và nút con rút chính xác về đúng nút cha thay vì bị rút nhầm về nút ông nội.

## 15/12/2026 — Exam Studio 0.5.6: Không gian xem & sửa Tài liệu (Document Dialog), Tiptap Table & Sửa giật câu `[code]`

- **Không gian xem & chỉnh sửa Tài liệu ngay trong app (Document Dialog)**:
  - Mở trực tiếp `.md`, `.txt`, `.docx`, `.pdf` ngay trong hộp thoại tương tự **Sơ đồ cây (Mind Map)** thay vì tự động đẩy ra VS Code/ứng dụng ngoài (vẫn giữ nút *Mở ngoài* khi cần), kèm nút **Phóng to / Thu nhỏ toàn màn hình** tự đổi icon mượt mà cho cả Tài liệu và Mind Map.
  - **Chỉnh sửa 1 trang trực quan với Tiptap (`.md`, `.txt`)**: Tái sử dụng trọn bộ thanh công cụ `.rt-sidebar` (H1–H3/P, Phông chữ, Cỡ chữ, Đậm/Nghiêng/Gạch chân/Gạch ngang, Chỉ số, Màu chữ/Tô nền + 5 màu gần nhất, Danh sách, Trích dẫn, Khối code, Ảnh, Công thức Toán) và tích hợp **`@tiptap/extension-table`** để hiển thị & sửa trực tiếp bảng Markdown từng ô, lưu trực tiếp xuống ổ đĩa + SQLite (`library_update_document_bytes`) và IndexedDB (`Ctrl+S`).
  - **Hỗ trợ `.docx` & `.pdf` an toàn**: `.docx` mở chế độ Chỉ đọc kèm Zoom & nút **Tạo bản sao `.md` để sửa** (bảo toàn 100% file Word gốc); `.pdf` nhúng trình xem PDF gốc kèm nút **`+ Ghi chú .md`**.
  - **Mục lục (TOC) & Chỉnh sửa trượt mượt `500ms`**: Mục lục tự xuống dòng không cắt chữ, có thanh kéo chỉnh độ rộng (`col-resize`) độc lập với thanh công cụ bên phải cố định `252px`, thu gọn thành nút tròn kiểu Google Docs, và hiệu ứng trượt mở/thu `500ms` đồng bộ cho cả Mục lục lẫn thanh công cụ Chỉnh sửa.
  - **Phóng to / Thu nhỏ (Zoom 70%–200%)**: Hỗ trợ nút `− / 100% / +`, phím tắt `Ctrl + +/-/0` và `Ctrl + Cuộn chuột`.
- **Khắc phục triệt để giật/chớp khi chuyển sang câu có `[code]` trong phòng làm bài**:
  - Thêm `scrollbar-gutter: stable` chống nhảy ngang, gỡ animation chớp `.question-panel`, giữ nguyên `<header>` khi chuyển câu, thay `scrollIntoView` đột ngột bằng reset cuộn gọn khi cần, và thêm cache `highlightCodeCached()` cho `highlight.js`.

## 14/12/2026 — Exam Studio 0.5.5: Nạp gói `.ZIP` Tài liệu tự động ghép Sơ đồ cây (Mind Map)

- **Nạp gói `.ZIP` cho Thư viện Tài liệu**: Hỗ trợ kéo thả hoặc chọn 1 file `.zip` (hoặc nhiều file `.md` + `.json` cùng lúc) để tự động giải nén, lọc file hệ thống (`__MACOSX/`, `.DS_Store`), lấy tiêu đề từ `# Heading` và ghép cặp từng tài liệu (`.md`, `.pdf`, `.txt`…) với file `.json` sơ đồ cây chuẩn `MindMapNode` tương ứng.
- **Tự động sinh & bảo toàn Sơ đồ cây**: Tự tạo sơ đồ tư duy từ cấu trúc Markdown cho các file `.md` chưa có JSON riêng, giữ nguyên file JSON sơ đồ đứng độc lập, và tự động gắn thêm `mindmap` khi nạp lại tài liệu trùng SHA-256 trên cả SQLite (Desktop) và IndexedDB (Web).
- **Xem trước danh sách ghép cặp**: Hộp thoại *Thêm tài liệu* hiển thị trực tiếp số lượng tài liệu và trạng thái sơ đồ cây (`+ Sơ đồ JSON`, `+ Sơ đồ từ MD`) trước khi lưu.

## 14/12/2026 — Exam Studio 0.5.4: Làm mới giao diện Dark Mode (Charcoal Graphite & Xanh lá trầm)

- **Thiết kế lại bảng màu Dark Mode**: Chuyển sang nền xám than trung tính (`#141416` / `#1c1c1f` / `#26262a`) kết hợp nút chính màu xanh lá trầm (`#1f8a65`) và điểm nhấn `#4ec99b` dịu mắt, hiện đại.
- **Tối ưu độ rõ cho thanh chỉnh sửa câu hỏi (`.rt-sidebar`) & `<mark>`**: Tách nền thanh định dạng bên phải sáng hơn (`#252529`), tăng độ tương phản nhãn/icon/nút công cụ và sửa chữ tô nền vàng trong Dark Mode dễ đọc hơn.

## 14/12/2026 — Exam Studio 0.5.3: Sửa lỗi đứng app khi giải nén ZIP lớn, thêm thanh tiến trình & nhật ký lỗi

- **Sửa lỗi đứng app khi nạp gói `.zip`**: Khắc phục lỗi deadlock `DecompressionStream` khi giải nén file nén DEFLATE >64 KB (như ảnh PNG trong gói đề `.zip`), giúp giải nén và nạp 30 câu + ảnh trong vài chục mili-giây.
- **Thanh tiến trình trực tiếp khi nạp đề**: Hiển thị rõ từng bước (*Đang giải nén ZIP…*, *Đang kiểm tra file…*, *Đang lưu ảnh (x/y) vào kho cục bộ…*) trong hộp thoại *Nạp đề*.
- **File báo lỗi `exam-studio-error.log`**: Mọi lỗi nạp đề, kiểm tra JSON, lưu ảnh hoặc xuất ZIP trên bản Desktop đều tự ghi kèm thời gian vào `<thư mục dữ liệu>/exam-studio-error.log`.

## 14/12/2026 — Exam Studio 0.5.2: Mind Map Tài liệu, Nạp nhiều JSON/ZIP, Lưu ảnh cục bộ & Xuất gói ZIP

- **Sơ đồ tư duy (Mind Map) cho Tài liệu**: Bổ sung trình xem Mind Map tương tác cho tài liệu trong kho, hỗ trợ tạo nhanh từ Markdown, tạo prompt AI và nạp/lưu sơ đồ JSON bền vững trong SQLite & IndexedDB.
- **Nạp nhiều file `.json` & gói `.zip` cùng lúc**: Hỗ trợ chọn nhiều file hoặc kéo-thả nhiều file `.json` / `.zip` vào hộp thoại *Nạp đề*, hiển thị danh sách file đã chọn, cho phép bỏ lẻ từng file và báo lỗi chính xác theo tên file + số câu.
- **Tự động lưu ảnh cục bộ (`Library/images/<sha256>.<ext>`)**: Khi nạp file JSON có đính kèm URL ảnh mạng (`http/https`), đường dẫn ảnh local trên máy (tuyệt đối hoặc tương đối cạnh file JSON trên Desktop), hoặc ảnh trong gói `.zip`, app tự động tải/copy vào kho cục bộ, chống trùng SHA-256 và lưu tham chiếu nội bộ `exam-media://` để xem offline 100%.
- **Xuất ngân hàng đề dạng gói `.zip` để chia sẻ cho team**: Nút *Xuất ZIP* đóng gói toàn bộ môn thành 1 file `.zip` gồm `manifest.json`, từng chủ đề tách riêng `topics/<chu-de>.json` và toàn bộ ảnh đính kèm trong `images/`, sẵn sàng nạp trực tiếp sang máy khác.

## 13/12/2026 — Exam Studio 0.5.1: Biểu đồ Tiến độ tương tác & Banner Light/Dark

- **Biểu đồ Tiến độ điểm trên Dashboard**: Nâng cấp bảng màu phân biệt rõ 6 môn, hiệu ứng nổi bật đường line đang trỏ & làm mờ (blur) các môn còn lại, kèm thẻ tooltip nổi chi tiết (tên môn, chế độ *Thi thử / Luyện tập*, điểm, số câu sai/đúng/trống, thời gian & thời lượng).
- **Banner logo Sáng/Tối trên Desktop**: Dùng trực tiếp `light-mode-logo.png` và `dark-mode-logo.png` cho cả bản Desktop thay vì icon + chữ.
- **Tinh chỉnh trang Góp ý**: Bổ sung dấu ngoặc kép cho dòng chữ trích dẫn.
- **Tự động đồng bộ `Cargo.lock`**: `scripts/package-update.ps1` tự đồng bộ `Cargo.lock` khi nâng phiên bản.

## 13/12/2026 — Exam Studio 0.5.0: Trình soạn thảo trực quan, Phông chữ, Tài liệu & UI/UX mới

- **Trình soạn thảo câu hỏi trực quan (Tiptap)**: Thay 6 ô `<textarea>` (*Câu hỏi, 4 Đáp án, Giải thích*) bằng trình soạn thảo WYSIWYG kèm sidebar cố định bên phải (tìm phông chữ, nhập cỡ chữ, kiểu chữ, bảng màu nổi + 5 màu dùng gần nhất, khối code tự highlight, chèn ảnh từ máy, chuyển nhanh sang bảng công thức toán học). Lưu ở `contentVersion: 2` có lọc HTML an toàn và giữ tương thích ngược 100% với đề cũ.
- **Cấu hình Phông chữ bền vững**: Chọn phông chữ mặc định trong *Cài đặt và dữ liệu*, hỗ trợ thêm font hệ thống hoặc tải file `.ttf/.otf/.woff/.woff2` offline, lưu bền vững qua các bản cập nhật và sao lưu.
- **Kho Tài liệu môn học (Rust + SQLite + Ổ đĩa)**: Thêm mục **Tài liệu** trên thanh điều hướng dùng chung môn & chủ đề với Ngân hàng; bản desktop lưu file vật lý tại `<Storage>/Library/subjects/<subject-id>/<asset-id>.<ext>` kèm metadata và chống trùng SHA-256 trong SQLite, hỗ trợ mở file bằng ứng dụng mặc định, thùng rác/khôi phục, kéo-thả thêm nhiều file và **Chuẩn bị cho AI** tạo prompt sẵn.
- **Làm mới UI/UX toàn app**:
  - Bảng thống nhất cho **Ngân hàng câu hỏi**, **Lịch sử làm bài** (thêm sắp xếp *Mới nhất / Cũ nhất / Điểm*) và **Phân bố theo chủ đề** trong *Tạo đề*.
  - Nâng cấp toàn bộ dropdown `<select>` sang Custom Dropdown đồng bộ Light/Dark; hiệu ứng mở/đóng mượt mà cho *Đáp án & giải thích* và *Biến câu động*.
  - Hàng đợi **Last Accessed (LRU)** cho 4 ô chọn môn nhanh và lưới mốc thời gian 3×2 cố định (`15m–120m`, `∞`) không gây nhảy bố cục khi đổi chế độ *Thi thử / Luyện tập*.
- **Kiểm thử**: Bổ sung bộ unit test local (`npm run test:local` — 22/22 pass) và 5/5 test Rust (gồm SHA-256 và quản lý file tài liệu trên ổ đĩa).

## 13/12/2026 — Tài liệu và bộ mẫu AI chat

- Thêm [bộ mẫu AI chat](docs/ai-chat/HUONG-DAN.md) gồm prompt, JSON mẫu và hướng dẫn. Cập nhật README cho người xem GitHub và chuyển đặc tả câu hỏi sang tài liệu riêng.

- Ghi lại kết quả phần phát hành Ubuntu/macOS đã thực hiện ngày 12/12.
- Bổ sung [thiết kế Thư viện tài liệu và tạo câu hỏi bằng AI](docs/DOCUMENT_LIBRARY_AND_AI_PLAN.md): tổ chức theo môn/chủ đề, lưu file local, dùng tài khoản AI chat hiện có qua quy trình thủ công có hỗ trợ.
- Cập nhật thứ tự triển khai đề xuất trong [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md). Thư viện và kết nối AI vẫn là đề xuất, chưa có trong bản cài 0.4.3.

## 12/12/2026 — Chuẩn bị phát hành đa nền tảng trên mã nguồn 0.4.3

- Thêm cấu hình và script đóng gói `.deb` cho Ubuntu 24.04 x64, DMG cho macOS 13+ Intel và Apple Silicon.
- Khóa Tauri CLI 2.13.0 trong dependencies npm; tạo artifact theo nền tảng kèm SHA256SUMS và release-info.json. Điều chỉnh lockfile để cài dependencies trên Linux.
- Thêm workflow GitHub Actions chạy thủ công, build trên runner native, chạy test và kiểm tra gói. macOS mặc định dùng chữ ký ad hoc để chia sẻ nhóm; ký Developer ID/notarization là tùy chọn, không cần đưa lên App Store.
- Thêm script cài dependencies build Ubuntu và kiểm tra gói đã cài: desktop entry, icon, thư viện động của binary/plugin, khởi động app và SQLite trong đường dẫn Unicode riêng.
- Build và cài thành công `.deb` trên Ubuntu 24.04.3 x64 qua WSL. Khởi động app và kiểm tra schema SQLite thành công. Artifact local: `release/linux-x64/Exam-Studio-0.4.3-Ubuntu-24.04-amd64.deb`, khoảng 8,42 MiB, kèm checksum.
- Kiểm tra trong đợt 12/12: frontend build thành công; 36 test Node đạt trên Linux và Windows; 3 test Rust đạt trên Linux. Sửa test điều hướng cũ để rời trang kết quả qua Trang chủ trước khi tạo đề tiếp.
- Bổ sung [hướng dẫn phát hành](docs/RELEASING.md), cập nhật README và kế hoạch.

**Còn mở:** nghiệm thu trên Ubuntu Desktop thật; chạy workflow/build DMG và test trên Mac; nâng cấp trên dữ liệu đầy đủ; đăng gói lên GitHub Releases. Workflow chưa được chạy trên GitHub, chưa push hoặc publish trong đợt này. Chưa có DMG được nghiệm thu. Ubuntu/macOS hiện nâng cấp bằng gói mới; updater trong app vẫn chỉ hỗ trợ Windows.
