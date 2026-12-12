# Exam Studio

<img src="images/logo-desktop.png" alt="Logo Exam Studio" width="96">

**Exam Studio là ứng dụng desktop ôn luyện và thi thử offline bằng tiếng Việt.** Bạn chuẩn bị ngân hàng câu hỏi từ tài liệu của mình, nhập JSON, tạo đề theo môn và chủ đề rồi theo dõi kết quả. Ứng dụng dùng Tauri 2, Rust, TypeScript và SQLite.

## Bạn có thể làm gì?

- **Quản lý ngân hàng câu hỏi** theo môn và chủ đề. Nhập JSON, kiểm tra trùng, sửa hoặc xóa từng câu. App hỗ trợ câu trắc nghiệm một đáp án đúng, hình ảnh, đoạn code, công thức và câu động có thể đổi số liệu.
- **Luyện tập hoặc thi thử** với cấu hình số câu, độ khó và thời gian. Luyện tập hiện phản hồi ngay, còn thi thử cho xem kết quả sau khi nộp. Bài đang làm được lưu để làm tiếp.
- **Xem lịch sử và tiến độ** trên Dashboard, lọc theo môn và luyện lại câu sai hoặc bỏ trống. Có bản xem trước đề giấy A4 trong màn hình tạo đề.
- **Giữ dữ liệu trên máy** trong SQLite. Có thể đổi thư mục lưu, xuất bản sao lưu và chuyển ngân hàng cùng lịch sử sang máy khác.

## Cài đặt

| Hệ điều hành | Gói và trạng thái |
| --- | --- |
| Windows x64 | Tải bộ cài `.exe` tại [GitHub Releases](https://github.com/Binh205/Exam-Studio/releases). |
| Ubuntu 24.04 x64 | Gói `.deb` đã build, cài và mở thử qua WSL. Xem cách build và cài trong [hướng dẫn phát hành](docs/RELEASING.md). |
| macOS 13+ | Có cấu hình build DMG cho Intel và Apple Silicon. Đang chờ build và nghiệm thu trên Mac. [Hướng dẫn phát hành](docs/RELEASING.md). |

Người dùng cài bằng gói desktop và có thể ôn offline. Node.js, Rust và các công cụ ở phần dưới dành cho người build từ mã nguồn. SQLite mặc định nằm tại `~/Exam Studio/Data/exam-studio.sqlite3`. Vào **Cài đặt và dữ liệu** để đổi thư mục, sao lưu hoặc khôi phục.

## Tạo câu hỏi từ tài liệu bằng AI chat

Dùng tài khoản ChatGPT, Gemini, Claude hoặc AI chat bạn đang có. Exam Studio nhận file JSON kết quả qua màn hình Ngân hàng.

1. **Mở AI chat và đính kèm tài liệu ôn tập.** Có thể dùng slide, giáo trình, bài tập, đề mẫu hoặc đề đã thi, theo định dạng chat đọc được.
2. **Điền và gửi mẫu.** Điền môn, chủ đề, số câu, độ khó và kiểu biến thể vào [prompt mẫu](docs/ai-chat/PROMPT.md). Dán hoặc đính kèm prompt cùng [JSON mẫu](docs/ai-chat/questions.example.json) để AI trả về đúng cấu trúc.
3. **Tải `questions.json`.** Nếu AI chỉ trả văn bản, sao chép mảng JSON vào trình soạn thảo và lưu UTF-8.
4. **Nạp và kiểm tra.** Vào **Ngân hàng → Nạp JSON**, chọn môn đã tạo, chọn **Thêm** và bấm **Kiểm tra JSON**. Đối chiếu câu hỏi, đáp án và lời giải với tài liệu trước khi dùng. Sau đó mở **Tạo đề** để bắt đầu.

Có thể nạp JSON mẫu vào một môn thử để trải nghiệm ngay. Xem [hướng dẫn từng bước](docs/ai-chat/HUONG-DAN.md) và [chuẩn JSON, kể cả cú pháp câu động](docs/QUESTION_FORMAT.md).

## Chạy từ mã nguồn

Chuẩn bị Node.js 24.15 trở lên trong nhánh 24 LTS, Rust/Cargo và thư viện hệ điều hành theo [hướng dẫn Tauri](https://v2.tauri.app/start/prerequisites/). Trên Windows cần MSVC Build Tools và WebView2.

```sh
git clone https://github.com/Binh205/Exam-Studio.git
cd Exam-Studio
npm ci --ignore-scripts
npm run tauri -- dev
```

Trong PowerShell, có thể dùng `npm.cmd` thay `npm` nếu chính sách thực thi chặn `npm.ps1`. Để mở bản web khi phát triển, chạy `npm run dev`; bản web lưu bằng IndexedDB. Để kiểm tra mã nguồn, chạy `npm test` và `npm run build`. Các lệnh đóng gói theo hệ điều hành nằm trong [hướng dẫn phát hành](docs/RELEASING.md).

## Tài liệu dự án

- [Ghi chú thay đổi](CHANGELOG.md)
- [Việc còn mở](DEVELOPMENT_PLAN.md)
- [Thiết kế Thư viện tài liệu và nút xuất bộ mẫu AI](docs/DOCUMENT_LIBRARY_AND_AI_PLAN.md)
- [Báo lỗi hoặc góp ý](https://github.com/Binh205/Exam-Studio/issues)
