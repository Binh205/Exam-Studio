# Exam Studio — Đặc tả Study Pack v1, Quyết định Kiến trúc & Quy trình Nghiệp vụ

> Ghi nhận phiên làm việc ngày **19/12/2026** (trên nền `v0.5.9`, chưa bump version/đóng gói release).

---

## 1. Các quyết định kiến trúc & UI/UX đã chốt

| Hạng mục | Quyết định đã thống nhất |
| --- | --- |
| **Cổng Nhập / Xuất thống nhất** | Gom toàn bộ luồng nạp/xuất về **1 cổng duy nhất: `Study Pack`** (đặt ở header của *Ngân hàng*, *Tài liệu*, *Tạo đề*). Bỏ các nút trùng lặp (`Xuất ZIP`, `Nạp đề`, nút `Tài liệu` thừa trên tab Ngân hàng). |
| **Chế độ kiểm thử nạp** | **Strict Mode**: Phát hiện bất kỳ lỗi schema/cú pháp/thiếu ảnh nào → **chặn nạp hoàn toàn**, ghi log chi tiết từng lỗi + đề xuất sửa + nút **Copy log lỗi cho AI sửa** & tải `.md`. |
| **Chống nạp nhầm môn** | **Subject Mismatch Guard**: Nếu gói có tên môn rõ ràng (`hasExplicitSubject = true`) nhưng chưa có trong app → **mặc định chọn `Tạo môn học mới`**. Nếu người dùng tự chuyển sang gộp vào môn khác tên → hiện cảnh báo bắt buộc tích xác nhận. |
| **Gộp dữ liệu mặc định** | Khi trùng tên môn → mặc định **Gộp thông minh (Merge)**: tự lọc trùng câu hỏi (`findImportDuplicates`), tự lọc trùng tài liệu theo `SHA-256`, giữ nguyên lịch sử làm bài. Vẫn cho đổi sang *Tạo môn mới* hoặc *Ghi đè*. |
| **Cứu hộ khi nạp nhầm** | Có đủ 3 lớp: (1) **Hoàn tác đợt nạp** ngay sau khi nạp, (2) **Chuyển môn hàng loạt** cho Tài liệu (giữ nguyên Mindmap & Topic), (3) **Chuyển Chủ đề + Câu hỏi sang môn khác** ngay trong hộp thoại Chủ đề của Ngân hàng (hỗ trợ tạo môn mới ngay tại chỗ). |
| **Bố cục Study Pack Workspace** | Mở dạng modal rộng (`doc-dialog pack-dialog`), giữ **đúng 1 thanh header trên cùng** (`.modal-heading`: trái = `Study Pack`, phải = `[Nạp tài liệu \| Xuất tài liệu \| Mẫu]` + nút `×`). Bỏ nút Toàn màn hình và bỏ footer `Đóng`. |
| **Xuất gói chọn lọc chi tiết** | Chọn môn 1 hàng ngang (nhãn trái, `.cselect` phải); 6 ô box 3×2 gọn gàng (`Tất cả`, `Ngân hàng`, `Đề mẫu`, `Ma trận`, `Tài liệu`, `Mindmap`) + bảng tích chọn chi tiết từng Chủ đề / Mã đề / Ma trận / Tài liệu / Mindmap bên dưới. Giữ nguyên vị trí cuộn (`scrollTop`) khi tích/bỏ tích. |
| **Ngân hàng câu hỏi (2 cột)** | Khóa cố định bố cục 2 cột (không nhảy/resize layout): cột trái luôn hiện sẵn A/B/C/D (chưa lộ đáp án), cột phải dành sẵn cho Giải thích. Click trực tiếp vào đáp án hoặc icon con mắt → tô màu đáp án đúng/sai + hiện Giải thích mượt `0.5s`. Có công tắc **Hiện sẵn đáp án** trên toolbar. |
| **Scrollbar toàn ứng dụng** | Mẫu **Floating Slim + Emerald Hover/Drag**: bỏ 2 nút mũi tên Windows, rãnh trong suốt, con trượt mảnh lơ lửng (`10px` với `3px` viền trong suốt), hover/kéo chuyển màu `--primary`. |
| **Chuẩn UI Framework** | Luôn gọi `enhanceSelects(container)` cho mọi `<select>` render động; dùng `.button.chip` / `.button.icon-button` đúng hệ thống; tuân thủ nguyên tắc **Single Scroll Container** (tránh scrollbar chồng nhau) và chuyển động **`0.5s cubic-bezier(0.22, 1, 0.36, 1)`**. |

---

## 2. Chuẩn định dạng `Exam Studio Study Pack v1`

```text
<subject-slug>-study-pack.zip
├── manifest.json                 # Bắt buộc ở gốc: format="exam-studio-study-pack", version=1
├── bank/*.json                   # (Tùy chọn) Ngân hàng câu hỏi theo chủ đề
├── exams/*.json                  # (Tùy chọn) Đề mẫu / Mã đề luyện riêng (ExamSet)
├── presets/presets.json          # (Tùy chọn) Cấu hình ma trận mẫu đề (ExamPreset)
├── docs/*                        # (Tùy chọn) Tài liệu ôn tập (.md, .pdf, .docx, .txt, ...)
├── mindmaps/*.mindmap.json       # (Tùy chọn) Sơ đồ tư duy dạng cây MindMapNode
└── images/*                      # (Tùy chọn) Ảnh đính kèm dùng chung
```

### Ràng buộc dữ liệu bắt buộc (Strict Rules)
1. `manifest.json`: `format === "exam-studio-study-pack"`, `version === 1`, `subject.name` không rỗng; mọi đường dẫn tương đối không chứa `..` và phải tồn tại chính xác trong ZIP.
2. Câu hỏi (`bank/*.json`, `exams/*.json`): `question` chuỗi không rỗng; `options` mảng 2–12 chuỗi không rỗng; `answer` là **số nguyên 0-based** (`0 = A, 1 = B...`); `difficulty` thuộc `easy | medium | hard`; ảnh tương đối (`images/...`) phải tồn tại trong ZIP.
3. Mindmap (`mindmaps/*.json`): đối tượng JSON hợp lệ có `title` không rỗng, tùy chọn `summary` và mảng `children` đệ quy tối đa 14 cấp.
4. `presets/presets.json`: mỗi preset phải thỏa `validExamSettings` (bắt buộc có `rules.length >= 1`).
5. **Tương thích ngược (Legacy Auto-Adapter)**: Nếu ZIP không có `manifest.json`, tự tách `*-backup.json` (ngân hàng), `chapters/*.md` (tài liệu + đọc metadata `> Môn: ... | Chủ đề: ...`), ghép cặp linh hoạt `01-...` ↔ `Chương-01--...--mindmap.json` qua `extractChapterCode()`, nhưng **vẫn áp dụng Strict Validation** cho toàn bộ JSON, câu hỏi và mindmap.

---

## 3. Quy trình nghiệp vụ (Business Workflows)

### A. Quy trình Nạp học liệu (`.zip` hoặc `.json`)
1. Người dùng mở **Study Pack → Nạp tài liệu** từ bất kỳ màn hình nào (*Ngân hàng / Tài liệu / Tạo đề*).
2. Kéo thả hoặc chọn file `.zip` (hoặc `.json` lẻ).
3. Hệ thống chạy **Strict Validator** (`inspectStudyPackZip` / `inspectStudyPackJson`):
   - **Nếu có lỗi (`errors.length > 0`)**: Khóa nút Nạp → hiển thị danh sách lỗi + đề xuất sửa → người dùng bấm **Copy log lỗi cho AI sửa** gửi AI fix lại gói rồi nạp lại.
   - **Nếu hợp lệ (`0 lỗi`)**: Hiển thị màn hình Duyệt nạp:
     - Tự áp dụng **Subject Mismatch Guard** (khớp tên môn → mặc định *Gộp thông minh*; chưa có môn → mặc định *Tạo môn mới*).
     - Cho phép bật/tắt từng nhóm dữ liệu và chỉnh nhanh Topic của từng tài liệu.
4. Bấm **Nạp gói học liệu vào Exam Studio** (Atomic Commit):
   - Localize ảnh `images/` vào kho media offline → tạo/gộp Môn & Topics → lọc trùng & thêm câu hỏi → thêm Đề mẫu & Ma trận → lưu Tài liệu & Mindmap vào SQLite/IndexedDB.
5. Màn hình kết quả hiển thị thống kê + nút **Hoàn tác đợt nạp này** (nếu cần rút lại ngay).

### B. Quy trình Xuất học liệu chọn lọc
1. Mở **Study Pack → Xuất tài liệu**.
2. Chọn môn học ở thanh ngang trên cùng.
3. Ấn vào các box thành phần để bật/tắt (`Tất cả`, `Ngân hàng`, `Đề mẫu`, `Ma trận`, `Tài liệu`, `Mindmap`).
4. Ở khung chi tiết bên dưới, tích/bỏ tích từng **Chủ đề**, **Mã đề**, **Ma trận**, **Tài liệu** hoặc **Mindmap** cụ thể (hỗ trợ xuất Mindmap độc lập không kèm tài liệu gốc).
5. Bấm **Xuất Study Pack (.zip)** → tải file `.zip` chuẩn v1 (đảm bảo nạp ngược lại 0 lỗi).

### C. Quy trình tạo học liệu mới bằng AI
1. Mở **Study Pack → Mẫu**.
2. Chọn phạm vi (`Trọn bộ` / `Ngân hàng + Đề mẫu` / `Tài liệu + Mindmap`) và chọn môn có sẵn (để tự chèn sẵn tên môn & danh sách chủ đề) hoặc nhập tên môn mới.
3. Bấm **Copy Prompt cho AI** (có thể tải thêm **Gói mẫu chuẩn `.zip`** gửi kèm) → gửi cho ChatGPT/Claude/Gemini kèm slide bài giảng → nhận file `.zip` ném thẳng vào tab **Nạp tài liệu**.

### D. Quy trình xử lý khi lỡ nạp nhầm môn
- **Với Tài liệu**: Vào tab `Tài liệu` → tích chọn các tài liệu nạp nhầm → bấm **Chuyển môn** trên thanh tác vụ hàng loạt → chọn môn đích hoặc *Tạo môn học mới ngay tại đây*.
- **Với Ngân hàng câu hỏi**: Vào tab `Ngân hàng` → bấm `Chủ đề · ...` → tích chọn các chủ đề nạp nhầm → bấm **Chuyển môn cho chủ đề đã chọn** → chọn môn đích hoặc *Tạo môn học mới ngay tại đây*.

---

## 4. Trạng thái mã nguồn & Việc còn lại khi tiếp tục

### Các file đã tạo / chỉnh sửa trong phiên
- **Mới**:
  - `src/studyPack.ts` — Schema Study Pack v1, Strict Validator (`.zip` + `.json`), Legacy Adapter, AI Error Repair Prompt, Selective Exporter, Template Generator, AI Prompt Builder.
  - `src/packWorkspace.ts` — Giao diện Study Pack Workspace (3 tab, Subject Mismatch Guard, Undo, Granular Export Picker).
  - `tests/study-pack.test.ts` — Bộ 7 test tự động (7/7 pass, có test trực tiếp trên bộ `CO3011-QLDAPM-Complete-Pack`).
  - `docs/STUDY_PACK_SPEC_AND_DECISIONS.md` — Tài liệu đặc tả & handover này.
- **Chỉnh sửa**:
  - `src/main.ts` — Tích hợp Study Pack Workspace, Atomic Commit + Undo, Bulk Move (Tài liệu & Chủ đề/Câu hỏi), Layout 2 cột cho `bankCard` + nút `Hiện sẵn đáp án`.
  - `src/style.css` — Style Study Pack Workspace, Global Floating Slim + Emerald Scrollbar, Layout 2 cột không giật cho Ngân hàng câu hỏi.
  - `CHANGELOG.md` — Ghi nhận toàn bộ thay đổi vào mục `Chưa phát hành (Unreleased)`.

### Checklist khi quay lại làm tiếp / phát hành
- [ ] Test thực tế trên Desktop Tauri (`npm run desktop`) để kiểm tra lưu SQLite + chuyển môn tài liệu + cứu dữ liệu `CO3011` nạp nhầm trên bản production.
- [ ] Rà soát xem còn modal/view nào cần chỉnh nhẹ về mật độ hoặc `Single Scroll Container` không.
- [ ] Khi chốt phát hành: áp dụng quy tắc version trong `AGENTS.md` (`0.5.9` → `0.6.0` đồng bộ `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `Cargo.lock`, `CHANGELOG.md`), chạy `scripts/package-update.ps1`, commit & push tag `v0.6.0`.
