# Phát hành Exam Studio trên Ubuntu và macOS

Phạm vi bản 0.4.3: ứng dụng **Tauri 2 + Rust + SQLite**, giao diện TypeScript. Người dùng cài gói phát hành, không cần Node.js, Rust, Docker hoặc máy chủ database. Các công cụ dưới đây chỉ dành cho người build.

Mục tiêu là **chia sẻ trực tiếp cho bạn bè qua GitHub Releases hoặc gửi file**, không đưa lên App Store. Bản DMG ad hoc có thể dùng để thử trong nhóm mà không cần chứng chỉ trả phí; người nhận có thể phải xác nhận mở app một lần. Ký Developer ID và notarization là lựa chọn nâng cấp trải nghiệm tải/mở khi muốn, không phải điều kiện để bắt đầu test trong nhóm và cũng không yêu cầu đăng App Store.

| Hệ điều hành mục tiêu | Kiến trúc | Gói | Môi trường build |
| --- | --- | --- | --- |
| Ubuntu 24.04 LTS | x86_64 / amd64 | `.deb` | Ubuntu 24.04 x64 |
| macOS 13 trở lên | Apple Silicon / arm64 | `.dmg` riêng | Mac arm64 |
| macOS 13 trở lên | Intel / x64 | `.dmg` riêng | Mac Intel |

Chưa cam kết Ubuntu 22.04, Linux ARM, các distro khác hoặc macOS cũ hơn. Build trên Ubuntu 24.04 sử dụng thư viện hệ thống của bản này; metadata `.deb` yêu cầu `libc6 >= 2.39` để tránh cài nhầm lên nền quá cũ. Muốn hỗ trợ Ubuntu cũ phải build và nghiệm thu trên nền tương ứng. Bộ cài Windows và luồng cập nhật Windows hiện có được giữ riêng.

## 1. Cài và dùng trên Ubuntu

Tải gói từ [GitHub Releases](https://github.com/Binh205/Exam-Studio/releases) sau khi người quản lý đăng bản phát hành. Hiện quy trình build chỉ tạo artifact, không tự đăng release.

Trong thư mục chứa file tải về:

```bash
sha256sum -c SHA256SUMS
sudo apt install ./Exam-Studio-0.4.3-Ubuntu-24.04-amd64.deb
```

Dùng `apt install ./...` để hệ thống giải quyết các thư viện runtime từ Ubuntu repositories. Lần cài đầu có thể cần Internet để tải GTK/WebKitGTK. Sau đó app và ngân hàng câu hỏi sử dụng offline. Mở **Exam Studio** trong danh sách ứng dụng hoặc chạy `exam-studio` từ terminal. Icon và desktop entry được đóng gói cùng app.

Nâng cấp: đóng app, xuất bản sao lưu từ **Cài đặt và dữ liệu**, rồi chạy lại `sudo apt install ./<gói-bản-mới>.deb`. Dùng phiên bản mới hơn trong các file cấu hình trước khi build; `apt` nhận số phiên bản trong metadata, không dựa vào tên file.

Gỡ cài đặt:

```bash
sudo apt remove exam-studio
```

Gói không có script xóa dữ liệu người dùng. Chỉ xóa thư mục dữ liệu khi bạn chủ động muốn bỏ dữ liệu sau khi sao lưu.

## 2. SQLite và chuyển máy

- SQLite mặc định: `~/Exam Studio/Data/exam-studio.sqlite3` trên cả Ubuntu và macOS.
- Cấu hình Ubuntu: `${XDG_CONFIG_HOME:-~/.config}/com.examstudio.app/desktop-settings.json`.
- Cấu hình macOS: `~/Library/Application Support/com.examstudio.app/desktop-settings.json`.
- Chọn **Cài đặt và dữ liệu → Lưu trữ → Đổi thư mục** để dùng thư mục khác. App sao chép dữ liệu sang nơi mới và giữ bản cũ. Không ghi đè một SQLite đã có ở nơi đến.
- Sao lưu/khôi phục: ưu tiên **Xuất bản sao lưu / Khôi phục từ file** trong app để chuyển ngân hàng, lịch sử và bài đang làm. Nếu sao chép SQLite thủ công, đóng hẳn app trước khi sao chép; không chép riêng file database khi app còn ghi WAL. Thử phục hồi bằng bản sao ở thư mục riêng trước khi thay dữ liệu chính.
- Biến `EXAM_STUDIO_DATA_DIR=/đường/dẫn/tuyệt/đối` dành cho kiểm thử: tách cả cấu hình, SQLite và WebView khỏi dữ liệu thật. Bỏ biến này để trở lại thư mục mặc định.

Không trỏ đồng thời nhiều máy vào cùng SQLite trên thư mục mạng hoặc đồng bộ đám mây đang hoạt động. Chuyển bản sao lưu giữa các máy sau khi đóng app.

## 3. Build `.deb` trên Ubuntu 24.04 x64

Toolchain dùng để nghiệm thu: **Node.js 24.23.0**, **Rust 1.100.1**, Tauri CLI **2.13.0** đã khóa trong `package-lock.json`. Cài Node từ [Node.js](https://nodejs.org/en/download) và Rust qua [rustup](https://rustup.rs/). Clone mã nguồn lên filesystem Linux; khi dùng WSL nên build trong thư mục home Linux thay vì `/mnt/c` hoặc `/mnt/d` để tránh chi phí I/O.

```bash
sudo bash scripts/setup-ubuntu.sh
rustup toolchain install 1.100.1 --profile minimal
rustup override set 1.100.1
node --version
rustc --version
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run package:linux
cargo test --release --manifest-path src-tauri/Cargo.toml --target x86_64-unknown-linux-gnu --locked
```

`--ignore-scripts` tránh tải Electron cũ khi build Tauri; CLI Tauri và các binary frontend được cung cấp qua dependencies npm theo nền tảng. Không dùng chung `node_modules` giữa Windows/Linux/macOS.

Script setup cài compiler, GTK3, WebKitGTK 4.1, OpenSSL, Ayatana AppIndicator, librsvg, patchelf và các công cụ kiểm tra desktop/headless. Danh sách chính xác ở `scripts/setup-ubuntu.sh`. SQLite được nhúng qua `rusqlite` nên người dùng không phải cài SQLite server.

Kết quả:

```text
release/linux-x64/
  Exam-Studio-0.4.3-Ubuntu-24.04-amd64.deb
  SHA256SUMS
  release-info.json
```

Gói gốc nằm trong `src-tauri/target/x86_64-unknown-linux-gnu/release/bundle/deb/` nếu không đổi `CARGO_TARGET_DIR`. Script tìm đường dẫn thực qua Cargo metadata.

Nghiệm thu gói đã cài, dùng dữ liệu kiểm thử riêng:

```bash
sudo apt install ./release/linux-x64/*.deb
bash scripts/verify-deb.sh release/linux-x64/*.deb
```

Script kiểm tra metadata, desktop entry, thư viện động và mở binary thực bằng D-Bus + Xvfb; chờ SQLite có schema hợp lệ trong đường dẫn Unicode riêng. Script không tắt sandbox WebKit. Đây là smoke test khởi động, chưa thay thế kiểm tra thao tác trên desktop Ubuntu thật.

Trước khi chia sẻ rộng, thử trên Ubuntu desktop 24.04 sạch (cả Wayland và X11): mở từ menu, nạp JSON, câu động, làm/nộp bài, lịch sử, ảnh/công thức, dialog chọn file, đổi thư mục, sao lưu/khôi phục, nâng cấp từ phiên bản trước và gỡ/cài lại. So sánh môn/câu/lịch sử/bài đang làm trước và sau nâng cấp. Lần chạy trong WSL không đủ để cam kết toàn bộ hành vi GNOME hoặc driver GPU.

## 4. Build và cài DMG trên macOS

Cần máy Mac cùng kiến trúc gói, Xcode Command Line Tools (`xcode-select --install`), Node và Rust ở phiên bản trên. Hai gói độc lập giúp người dùng chọn đúng Intel hoặc Apple Silicon; chưa build universal binary.

```bash
rustup toolchain install 1.100.1 --profile minimal
rustup override set 1.100.1
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run package:mac
```

Script chọn kiến trúc máy hiện tại; có thể chỉ rõ `-- --target aarch64-apple-darwin` hoặc `-- --target x86_64-apple-darwin`. Script từ chối target khác Rust host để tránh tạo nhầm artifact. Kết quả nằm ở `release/macos-arm64/` hoặc `release/macos-x64/`, gồm DMG, SHA256SUMS và release-info.json.

Mặc định dùng chữ ký **ad hoc** phục vụ thử nghiệm/chia sẻ nhóm. Bản này chưa được Apple notarize và có thể bị Gatekeeper chặn lần mở đầu. Không cần đăng ký App Store để gửi DMG cho bạn bè.

### Bạn bè tải và mở bản thử

1. Trên Mac, vào **Apple menu → About This Mac**: nếu có **Chip Apple M…**, tải `macOS-arm64.dmg`; nếu có **Processor Intel**, tải `macOS-x64.dmg`.
2. Tải file do bạn chia sẻ hoặc từ GitHub Releases của dự án, mở DMG, kéo **Exam Studio** vào **Applications**, rồi eject DMG.
3. Mở Exam Studio từ Applications. Nếu chỉ báo không xác minh được nhà phát triển hoặc chưa được Apple kiểm tra, đóng thông báo, mở **System Settings → Privacy & Security → Open Anyway**, xác nhận app Exam Studio và mở lại. Chỉ làm bước này cho đúng file bạn tin cậy. Những cảnh báo app bị hỏng hoặc chứa malware cần kiểm tra lại gói, không coi là cảnh báo thông thường.
4. Nạp JSON và dùng app; người nhận không cần Xcode, Node, Rust hay tài khoản developer.

[Apple hướng dẫn cho phép mở riêng một app](https://support.apple.com/en-us/102445). Không cần tắt Gatekeeper toàn hệ thống hay chạy lệnh gỡ bảo vệ hàng loạt. Sau khi được cho phép, app thường mở bình thường ở các lần sau; chính sách máy do tổ chức quản lý có thể hạn chế quyền cho phép này.

Để bạn bè tải nhanh mà không cần đăng nhập GitHub, người quản lý đưa DMG lên **GitHub Release công khai**. Artifact ở trang Actions dùng cho người build; đó chưa phải link phát hành cho người dùng cuối.

### Bản ký Developer ID và notarize

Cần Apple Developer account, chứng chỉ **Developer ID Application** và quyền notarization. Trên máy có certificate trong Keychain, đặt `APPLE_SIGNING_IDENTITY` theo đúng tên certificate. Trên CI, thêm `APPLE_CERTIFICATE` (nội dung `.p12` base64) và `APPLE_CERTIFICATE_PASSWORD` trong repository secrets. Không commit certificate hoặc mật khẩu.

Chọn một luồng xác thực notarization:

- Apple ID: `APPLE_ID`, `APPLE_PASSWORD` (app-specific password), `APPLE_TEAM_ID`.
- App Store Connect API: `APPLE_API_ISSUER`, `APPLE_API_KEY` (key ID), `APPLE_API_KEY_PATH` (đường dẫn file `.p8` chỉ tồn tại trên máy build). Workflow hiện cấu hình luồng Apple ID; dùng API cần bổ sung bước tạo file tạm từ secret và xóa sau job.

```bash
npm run package:mac -- --signed
bash scripts/verify-macos.sh release/macos-arm64/*.dmg aarch64-apple-darwin signed
# Máy Intel: dùng thư mục macos-x64 và target x86_64-apple-darwin.
```

Tauri thực hiện ký và yêu cầu notarization trong quá trình bundle. Bước verify kiểm tra DMG, bundle ID, macOS tối thiểu, kiến trúc Mach-O, chữ ký; ở chế độ signed còn kiểm tra Gatekeeper và stapled ticket của app. Chỉ ghi là bản ký/notarize thành công nếu toàn bộ kiểm tra chế độ signed đã qua. Bản ad hoc vẫn có thể chia sẻ nhóm theo hướng dẫn trên. `release-info.json` ghi chế độ build được yêu cầu, không thay thế kết quả xác thực của Apple.

Cài: mở DMG, kéo **Exam Studio.app** vào **Applications**, eject DMG, mở app từ Applications. Nâng cấp: sao lưu, đóng app rồi thay app trong Applications bằng bản mới. Gỡ: chuyển app từ Applications vào Trash; dữ liệu trong home người dùng được giữ.

Trước phát hành cần thử launch từ DMG tải qua trình duyệt (có quarantine), nạp JSON, font/công thức/ảnh, làm bài, lịch sử, chọn file/thư mục, chuyển dữ liệu và nâng cấp trên Mac Intel lẫn Apple Silicon. Pipeline xác thực cấu trúc gói không tự chứng minh tất cả các luồng UI này.

## 5. GitHub Actions và phát hành

Workflow `.github/workflows/desktop-packages.yml` chạy thủ công tại **Actions → Ubuntu and macOS packages → Run workflow**, chọn branch/commit muốn build.

- Ubuntu: runner `ubuntu-24.04`, tạo và kiểm tra `.deb`.
- Apple Silicon: runner `macos-15`.
- Intel: runner `macos-15-intel`.
- `signed_macos=false`: DMG thử nghiệm ad hoc. `true`: yêu cầu đủ Apple secrets và xác thực notarization.
- Tất cả job chạy npm tests và Rust tests; artifact có checksum, lưu 30 ngày.
- Workflow chỉ có quyền đọc repo và upload build artifact. Không tự tạo tag, đăng release hay thay đổi `latest.json` của Windows.

Trước đăng: đồng bộ phiên bản ở package.json/package-lock.json/Cargo.toml/Cargo.lock/tauri.conf.json; kiểm tra `git diff`, chạy workflow trên commit đã chốt, tải artifact và nghiệm thu desktop thật. Tạo GitHub Release với tag cùng phiên bản, đính kèm `.deb`, hai `.dmg`, checksum và ghi chú hệ điều hành/kiến trúc. Vì các thư mục đều có `SHA256SUMS` và `release-info.json`, đổi tên hai file phụ theo nền tảng khi đính kèm chung một release để tránh trùng tên; tên gói không cần đổi. Nếu cùng release có bộ cài Windows, giữ nguyên tên/URL của bộ cài, `.sig` và `latest.json` Windows.

Ubuntu và macOS hiện **nâng cấp thủ công bằng gói mới**; mục cập nhật trong app chỉ hỗ trợ Windows. Không đưa `.deb` vào manifest updater Tauri, không báo đã có auto-update macOS khi chưa cấu hình artifact updater và kiểm thử chữ ký. Cập nhật tự động cho hai nền tảng là công việc tiếp theo, độc lập với đóng gói lần này.

## 6. Kết quả kiểm tra ngày 12/12/2026

Đã kiểm tra trên Ubuntu 24.04.3 x64 qua WSL, Node 24.23.0 và Rust 1.100.1:

- `npm ci --ignore-scripts` từ lockfile, frontend production build: thành công.
- 36 test Node/UI/SQLite: đạt trên Linux và Windows. Sửa một test cũ để rời trang kết quả qua nút Trang chủ trước khi tạo đề tiếp.
- 3 test Rust: đạt; kiểm tra schema Electron cũ, ID/snapshot, rollback và đổi thư mục SQLite có dấu, không ghi đè kho đã có.
- Gói `.deb`: build/cài thành công, khoảng 8,42 MiB; SHA-256 được kiểm tra lại từ bản sao tại thư mục phát hành Windows.
- Binary đã cài: desktop entry hợp lệ, có icon, đủ thư viện động; chạy qua D-Bus/Xvfb và khởi tạo schema SQLite hợp lệ ở đường dẫn Unicode riêng. Không dùng dữ liệu thật và không tắt sandbox WebKit.

macOS đã có cấu hình và workflow native cho hai kiến trúc; chưa chạy workflow hoặc build/chạy DMG tại máy phát triển Windows này. Không có artifact macOS được tuyên bố là đã nghiệm thu. Còn cần chạy Actions và gửi DMG cho người có Mac test; chưa push hoặc đăng gói lên GitHub Releases trong đợt local này. Nghiệm thu Ubuntu desktop thật và nâng cấp trên bộ dữ liệu đầy đủ cũng còn mở trong kế hoạch.

Ghi chú thay đổi đã thực hiện được tổng hợp tại [CHANGELOG.md](../CHANGELOG.md). Hướng tính năng tiếp theo là [Thư viện tài liệu và AI](DOCUMENT_LIBRARY_AND_AI_PLAN.md); tài liệu đề xuất không bổ sung những tính năng này vào gói 0.4.3 hiện có.

## Tài liệu nền tảng

- [Tauri: Debian packages](https://v2.tauri.app/distribute/debian/)
- [Tauri: macOS DMG](https://v2.tauri.app/distribute/dmg/)
- [Tauri: ký và notarize macOS](https://v2.tauri.app/distribute/sign/macos/)
- [Tauri: updater và các định dạng hỗ trợ](https://v2.tauri.app/plugin/updater/)
- [GitHub: runner và kiến trúc](https://docs.github.com/en/actions/how-tos/write-workflows/choose-where-workflows-run/choose-the-runner-for-a-job)
