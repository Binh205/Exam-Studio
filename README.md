<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="images/dark-mode-logo.png">
    <source media="(prefers-color-scheme: light)" srcset="images/light-mode-logo.png">
    <img alt="Exam Studio" src="images/light-mode-logo.png" width="320">
  </picture>

  <p><strong>Không gian ôn luyện, quản lý tài liệu và thi thử 100% offline dành cho sinh viên &amp; người tự học.</strong></p>

  <p>
    <a href="https://github.com/Binh205/Exam-Studio/releases/latest">
      <img src="https://img.shields.io/github/v/release/Binh205/Exam-Studio?label=Phi%C3%AAn%20b%E1%BA%A3n&color=0d9488&style=flat-square" alt="Latest Release">
    </a>
    <a href="https://github.com/Binh205/Exam-Studio/releases">
      <img src="https://img.shields.io/github/downloads/Binh205/Exam-Studio/total?label=T%E1%BA%A3i%20v%E1%BB%81&color=0f766e&style=flat-square" alt="Total Downloads">
    </a>
    <img src="https://img.shields.io/badge/N%E1%BB%81n%20t%E1%BA%A3ng-Windows%20%7C%20Linux%20%7C%20macOS-334155?style=flat-square" alt="Platforms">
    <img src="https://img.shields.io/badge/Stack-Tauri%202%20%E2%80%A2%20Rust%20%E2%80%A2%20TypeScript%20%E2%80%A2%20SQLite-1e293b?style=flat-square" alt="Tech Stack">
  </p>

  <p>
    <a href="https://github.com/Binh205/Exam-Studio/releases/latest"><strong>⬇️ Tải bản mới nhất</strong></a>
    &nbsp;·&nbsp;
    <a href="#-tạo-học-liệu-bằng-ai-chatgpt--gemini--claude">🤖 Hướng dẫn nạp bằng AI</a>
    &nbsp;·&nbsp;
    <a href="CHANGELOG.md">📋 Ghi chú thay đổi</a>
    &nbsp;·&nbsp;
    <a href="https://github.com/Binh205/Exam-Studio/issues">💬 Báo lỗi &amp; Góp ý</a>
  </p>
</div>

---

## Giới thiệu

**Exam Studio** là ứng dụng desktop mã nguồn mở giúp bạn gom trọn **ngân hàng câu hỏi, đề thi mẫu, ma trận barem, tài liệu ôn tập và sơ đồ tư duy (Mind Map)** vào một nơi duy nhất — chạy hoàn toàn cục bộ trên máy tính với SQLite, nhanh, riêng tư và không phụ thuộc Internet hay tài khoản đám mây.

- **100% Offline & Quyền sở hữu dữ liệu tuyệt đối**: Không đăng nhập, không telemetry theo dõi; toàn bộ dữ liệu nằm gọn trong thư mục trên máy bạn và có thể sao lưu / chuyển máy bất cứ lúc nào.
- **Tối ưu cho quy trình học với AI**: Tích hợp sẵn chuẩn gói **Study Pack v1 (`.zip` / `.json`)**, trình tạo Prompt và bộ kiểm thử chặt (Strict Validator) giúp sinh câu hỏi, tài liệu, sơ đồ tư duy từ ChatGPT / Gemini / Claude rồi nạp thẳng vào app chỉ trong vài giây.
- **Mở cho cộng đồng**: Dễ dàng đóng gói và chia sẻ trọn bộ học liệu theo môn học giữa các bạn sinh viên qua một file `.zip` duy nhất.

---

## Tính năng nổi bật

### 1. My Shelf — Cổng Nhập / Xuất chuẩn `Study Pack v1`
- **1 gói `.zip` cho cả môn học**: Gộp chung Ngân hàng câu hỏi, Mã đề luyện riêng, Barem ma trận, Tài liệu (`.md`, `.pdf`, `.docx`, ảnh) và Sơ đồ tư duy (`.json`).
- **Kiểm thử chặt (Strict Validator) & Tự sửa lỗi với AI**: Tự động phát hiện thiếu trường, sai chỉ số đáp án, thiếu ảnh hoặc lỗi cú pháp JSON; cung cấp nút **Copy log lỗi cho AI sửa** để sửa triệt để trước khi nạp.
- **An toàn dữ liệu**: Tự động chống nạp nhầm môn, hỗ trợ **Hoàn tác** ngay sau khi nạp, chuyển môn hàng loạt cho chủ đề/tài liệu và **Xuất chọn lọc chi tiết** từng thành phần.

### 2. Tạo đề thông minh & Barem ma trận
- **4 chế độ linh hoạt**: **Tạo nhanh**, **Phân bố chủ đề**, **Barem mẫu** (lưu & chỉnh sửa ma trận đến 60 dòng `Chủ đề × Độ khó`), và **Mã đề** (luyện riêng các đề thi các năm trước mà không làm rối ngân hàng chính).
- **Thi thử & Luyện tập**: Luyện tập xem đáp án và giải thích tức thì; Thi thử chấm điểm sau khi nộp kèm đồng hồ đếm ngược, đánh dấu cờ (flag), lưu nháp tự động và **Xem trước / In đề giấy A4**.

### 3. Ngân hàng câu hỏi & Trình soạn thảo Rich-Text thống nhất
- **Đa dạng loại câu hỏi**: Câu hỏi đơn, **Bộ câu hỏi nhóm** (Đề bài chung + nhiều câu con hiển thị chia đôi màn hình khi làm bài) và **Câu hỏi động** (tự sinh số liệu mới mỗi lần tạo đề).
- **Trình soạn thảo Rich-Text tích hợp**: Định dạng chữ, màu sắc, khối code tô màu cú pháp, chèn ảnh từ máy, công thức toán LaTeX — dùng chung cho cả Câu hỏi đơn lẫn Đề bài chung & Câu hỏi con của Nhóm câu hỏi.
- **Rà trùng lặp 2 cột**: So sánh song song câu hỏi trùng và tô màu trực tiếp phần giống/khác nhau để dọn sạch ngân hàng đề.

### 4. Thư viện Tài liệu & Sơ đồ tư duy (Mind Map)
- **Đọc & chỉnh sửa ngay trong app**: Xem và sửa trực tiếp `.md`, `.txt` (hỗ trợ bảng, mục lục trượt mượt, Zoom `70%–200%`), xem `.docx` và `.pdf` tích hợp.
- **Sơ đồ tư duy tương tác**: Hiển thị cây kiến thức trực quan, thu/mở từng nhánh hoặc toàn bộ cây, tự động lấy nét camera và ghi chú nổi cho từng nút kiến thức.

### 5. Dashboard phân tích & Trải nghiệm cá nhân hóa
- **Theo dõi tiến độ**: Biểu đồ điểm số, thống kê điểm yếu theo từng chủ đề và nút **Luyện lại câu sai / bỏ trống** sau mỗi lượt làm bài.
- **Giao diện hiện đại**: Hỗ trợ **Light / Dark Mode**, tỷ lệ hiển thị `75%–125%` (`Ctrl + / − / 0`), phông chữ tùy chỉnh, **Nhật ký lỗi (Error Log)** và tự động kiểm tra cập nhật trong ứng dụng.

---

## Cài đặt

Tải bản cài đặt mới nhất tại trang **[GitHub Releases](https://github.com/Binh205/Exam-Studio/releases/latest)**:

| Hệ điều hành | Định dạng | Trạng thái |
| :--- | :--- | :--- |
| **Windows (x64)** | Bộ cài `.exe` (NSIS, có ký số & tự động cập nhật) | Sẵn sàng — tải trực tiếp tại Releases |
| **Linux (Ubuntu 24.04 x64)** | Gói `.deb` | Hỗ trợ build từ mã nguồn ([hướng dẫn](docs/RELEASING.md)) |
| **macOS 13+ (Intel & Apple Silicon)** | Gói `.dmg` | Có sẵn cấu hình build ([hướng dẫn](docs/RELEASING.md)) |

> **Dữ liệu cục bộ**: Bản Desktop mặc định lưu tại `~/Exam Studio/Data/exam-studio.sqlite3` (bản Web dùng IndexedDB). Bạn có thể đổi thư mục lưu trữ, sao lưu hoặc khôi phục bất cứ lúc nào trong biểu tượng **⚙️ Cài đặt và dữ liệu**.

---

## Tạo học liệu bằng AI (ChatGPT / Gemini / Claude)

Bạn không cần gõ tay từng câu hỏi — hãy tận dụng tài khoản AI bất kỳ mà bạn đang có:

1. Mở **Exam Studio → My Shelf → tab `Mẫu`**.
2. Chọn môn/phạm vi muốn tạo để **sao chép Prompt chuẩn** (và tải gói mẫu `.zip` nếu cần).
3. Gửi Prompt kèm giáo trình / slide / đề cương của bạn cho ChatGPT, Gemini hoặc Claude để nhận file `.json` hoặc gói `.zip`.
4. Quay lại **My Shelf → tab `Nạp tài liệu`**, kéo thả file vừa tạo vào để hệ thống tự kiểm thử và nạp vào đúng môn, chủ đề, tài liệu và sơ đồ tư duy.
   - Nếu AI tạo sai định dạng, chỉ cần bấm **Copy log lỗi cho AI sửa** và gửi lại cho AI fix trong 1 lượt.

Xem thêm tài liệu chi tiết về định dạng tại [docs/QUESTION_FORMAT.md](docs/QUESTION_FORMAT.md) và [docs/STUDY_PACK_SPEC_AND_DECISIONS.md](docs/STUDY_PACK_SPEC_AND_DECISIONS.md).

---

## Chạy & đóng gói từ mã nguồn

Dành cho lập trình viên hoặc người muốn tự build / đóng góp mã nguồn.

### Yêu cầu môi trường
- **Node.js** `24.15+` (nhánh 24 LTS)
- **Rust / Cargo** và thư viện hệ thống theo [Tauri 2 Prerequisites](https://v2.tauri.app/start/prerequisites/) (Windows cần MSVC Build Tools & WebView2)

### Các lệnh thường dùng

```bash
# 1. Clone mã nguồn & cài thư viện
git clone https://github.com/Binh205/Exam-Studio.git
cd Exam-Studio
npm ci --ignore-scripts

# 2. Chạy bản Desktop (Tauri + Vite)
npm run desktop

# 3. Hoặc chạy nhanh bản Web trên trình duyệt (http://127.0.0.1:5173)
npm run dev

# 4. Kiểm tra kiểu TypeScript, build & chạy test
npm run build
npm test
```

*(Trên Windows PowerShell, nếu gặp hạn chế ExecutionPolicy hãy dùng `npm.cmd` thay cho `npm`. Xem chi tiết đóng gói bản phát hành tại [docs/RELEASING.md](docs/RELEASING.md).)*

---

## Đóng góp & Cộng đồng

Exam Studio luôn rộng mở đón nhận mọi đóng góp từ cộng đồng:

- **Báo lỗi hoặc đề xuất tính năng**: Mở một issue tại [GitHub Issues](https://github.com/Binh205/Exam-Studio/issues) (hoặc dùng ngay mục **Góp ý** có sẵn trong ứng dụng).
- **Đóng góp mã nguồn (Pull Request)**: Fork repo, tạo nhánh từ `dev` (`feature/...` hoặc `fix/...`), đảm bảo `npm run build` và `npm test` vượt qua rồi gửi Pull Request.
- **Tài liệu kỹ thuật**:
  - [CHANGELOG.md](CHANGELOG.md) — Chi tiết cập nhật qua từng phiên bản
  - [docs/STUDY_PACK_SPEC_AND_DECISIONS.md](docs/STUDY_PACK_SPEC_AND_DECISIONS.md) — Đặc tả chuẩn gói học liệu `Study Pack v1`
  - [docs/QUESTION_FORMAT.md](docs/QUESTION_FORMAT.md) — Quy chuẩn JSON câu hỏi & câu hỏi động
  - [docs/RELEASING.md](docs/RELEASING.md) — Quy trình đóng gói & phát hành đa nền tảng

Nếu thấy Exam Studio hữu ích cho việc ôn thi của bạn, hãy tặng dự án một **⭐ Star** trên GitHub nhé!
