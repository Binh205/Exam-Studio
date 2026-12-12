# Exam Studio — Ghi chú thay đổi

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
