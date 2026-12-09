# Exam Studio

Exam Studio là ứng dụng desktop ôn luyện offline. Bạn tự chuẩn bị ngân hàng câu hỏi JSON, nạp vào app, tạo đề, làm bài và xem lại kết quả.

Phiên bản desktop hiện tại là **0.4.1**. Giao diện tiếng Việt, có chế độ sáng, tối và theo hệ thống. Logo nằm trong `images/`, bản được đóng gói nằm trong `public/`.

Bảng màu lấy từ hai logo. Chế độ sáng dùng nền trắng ngà `#F7F6F2`, chữ navy `#10223A` và teal `#006B63` cho thao tác chính. Chế độ tối dùng nền navy `#0B1727`, bề mặt `#122339` và teal sáng `#21CDB4`. Vàng hổ phách đánh dấu câu và cảnh báo thời gian.

## Chạy bản desktop

- **Windows x64**. Mở bộ cài `Exam-Studio-0.4.1-Windows-x64-setup.exe`. Khi cài mới, bộ cài đề xuất `D:\Exam Studio\` nếu D là ổ đĩa cố định. Nếu máy không có ổ D, bộ cài đề xuất `%LOCALAPPDATA%\Exam Studio`. Bạn có thể chọn thư mục khác. Khi nâng cấp, bộ cài giữ đường dẫn cài đặt hiện tại.
- **macOS**. Mở file `.dmg` phù hợp với máy Intel hoặc Apple Silicon, kéo Exam Studio vào Applications. Tạo gói trên macOS theo phần hướng dẫn bên dưới.

SQLite lưu ngân hàng câu hỏi, lịch sử và bài đang làm trong `~/Exam Studio/Data/exam-studio.sqlite3`. Trên Windows, `~` là thư mục hồ sơ người dùng. Lần đầu mở bản này, nếu thư mục mới chưa có SQLite, ứng dụng sao chép dữ liệu cũ từ thư mục cấu hình hệ điều hành (trên Windows là `%APPDATA%\Exam Studio`).

Trong **Cài đặt và dữ liệu → Lưu trữ**, chọn **Đổi thư mục** để sao chép dữ liệu và tiếp tục dùng ở thư mục mới. Ứng dụng giữ bản cũ và yêu cầu chọn thư mục khác nếu nơi đến đã có SQLite của Exam Studio.

Nếu từng dùng bản trình duyệt, mở đúng địa chỉ cũ và chọn **Xuất bản sao lưu**. Trong bản desktop, chọn **Khôi phục từ file** để chuyển cả ngân hàng câu hỏi, lịch sử và bài đang làm. Có thể dùng chức năng sao lưu tương tự khi chuyển máy.

## Phát triển và đóng gói desktop

Mã nguồn desktop dùng Tauri 2 và Rust, với giao diện TypeScript/CSS hiện có. Máy phát triển cần Node.js, Rust/Cargo và các phụ thuộc hệ điều hành của Tauri. Trên Windows cần MSVC Build Tools và WebView2. [Điều kiện cài Tauri](https://v2.tauri.app/start/prerequisites/)

```powershell
npm.cmd ci
cargo install tauri-cli --version "^2" --locked
npm.cmd run desktop
npm.cmd run package:win
cargo test --manifest-path src-tauri/Cargo.toml
```

Trên Windows, `start.cmd` mở Tauri từ mã nguồn và dùng Node portable nếu có. Gói NSIS nằm dưới `src-tauri/target/release/bundle/nsis/`. Trên Ubuntu dùng `npm run package:linux` để tạo gói `.deb`. Trên macOS dùng `npm run package:mac` để tạo DMG theo kiến trúc đang build. Có thể chạy Electron với mã nguồn hiện tại bằng `npm run desktop:electron`.

Nếu đã chuẩn bị gói offline, đặt `tauri-tools/bin/cargo-tauri.exe`, `vendor/` và `vendor-config.toml` tại thư mục gốc dự án theo các đường dẫn này. `start.cmd` và `scripts/run.ps1` sẽ tìm bộ Rust cài trên Windows và dùng các crate đã tải. `Cargo.lock` nằm trong `src-tauri/`.

Để kiểm tra dữ liệu Electron trước khi dùng Tauri với dữ liệu chính, đóng ứng dụng và sao chép `exam-studio.sqlite3` sang thư mục riêng. Đặt `EXAM_STUDIO_DATA_DIR` thành đường dẫn tuyệt đối đến thư mục bản sao trong terminal chạy Tauri. Khi bỏ biến này, Tauri dùng thư mục dữ liệu mặc định của Exam Studio.

SQLite cấp khóa số nguyên tự tăng bằng `INTEGER PRIMARY KEY AUTOINCREMENT` cho môn, chủ đề, câu hỏi và lượt làm. Khi nạp JSON, ứng dụng tự cấp mã mới cho từng câu. Trường `id` trong tài liệu là tùy chọn và có thể được bỏ qua. Để thay câu hỏi và chủ đề của một môn, chọn **Ghi đè** trong dropdown **Cách nạp** và xác nhận sau khi kiểm tra thành công.

### Cập nhật bản Windows qua GitHub Releases

Trong **Cài đặt và dữ liệu → Cập nhật ứng dụng**, tùy chọn tự kiểm tra bật sẵn. Lần kiểm tra tự động đầu tiên đến hạn 30 ngày sau khi chạy bản này lần đầu. Nếu ứng dụng đã đóng khi đến hạn, đợt kiểm tra chạy vào lần mở kế tiếp. Có thể tắt tùy chọn hoặc bấm **Kiểm tra ngay**. Khi có bản mới, ứng dụng thông báo và chờ bạn chọn cài.

Trên máy phát hành Windows x64, đồng bộ số phiên bản trong `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock` và `src-tauri/tauri.conf.json`, rồi chạy:

```powershell
.\scripts\run.ps1 -Action package:update -ReleaseNotes 'Nội dung thay đổi'
```

Lệnh tạo bộ cài, file chữ ký `.sig` và `latest.json` trong `release/update-v<phiên bản>/`. Với repo mới, cần có commit đầu tiên trước khi tạo release. Đưa ba file lên cùng một release công khai với tag `v<phiên bản>`, ví dụ `v0.4.1`, rồi đặt release đó làm bản mới nhất. Giữ nguyên tên file vì `latest.json` chứa địa chỉ tải theo tag và tên bộ cài. Máy đang chạy 0.4.1 sẽ báo cập nhật khi có release mang số phiên bản cao hơn. [GitHub Releases của Exam Studio](https://github.com/Binh205/Exam-Studio-/releases)

Máy phát hành hiện tại đọc khóa ký từ `%LOCALAPPDATA%\Exam Studio Signing`. Nếu dùng máy phát hành khác, cung cấp cùng khóa và mật khẩu qua `TAURI_SIGNING_PRIVATE_KEY` và `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. File mật khẩu DPAPI chỉ đọc được với tài khoản Windows và máy đã tạo nó. Giữ một bản sao riêng của khóa và mật khẩu trong nơi lưu bí mật để tiếp tục phát hành cho các bản đã cài. [Hướng dẫn ký cập nhật của Tauri](https://v2.tauri.app/plugin/updater/)

## 1. Công nghệ và dependencies

| Thành phần | Lựa chọn |
| --- | --- |
| Ngôn ngữ | TypeScript 5.9.3, HTML, CSS và Rust |
| Công cụ phát triển và build | Vite 7.3.8 |
| Desktop và lưu dữ liệu | Tauri 2 và SQLite qua `rusqlite`, có lệnh chạy Electron để đối chiếu |
| Lưu dữ liệu bản web | IndexedDB trong trình duyệt |
| Highlight code | highlight.js |
| Đọc biểu thức câu hỏi động | jsep và bộ thực thi giới hạn của ứng dụng |
| Font đóng gói local | Inter và JetBrains Mono qua Fontsource |
| Kiểm tra logic và luồng UI | Node.js test runner, jsdom, fake-indexeddb và esbuild |

Các dependencies giao diện được khai báo trong `package.json` và khóa phiên bản trong `package-lock.json`. Dùng `npm ci` để cài đúng phiên bản. Các crate desktop được khai báo trong `src-tauri/Cargo.toml`.

Các mục 2–4 hướng dẫn cài công cụ phát triển và chạy biến thể web.

## 2. Chuẩn bị máy

Cài **Node.js 24 LTS, từ 24.15.0 trở lên**, sau đó mở lại terminal và kiểm tra hai lệnh sau. Bộ cài Node.js có kèm npm. [Tải Node.js từ trang chính thức](https://nodejs.org/en/download)

```powershell
node --version
npm.cmd --version
```

Trong PowerShell trên Windows, dùng `npm.cmd` giúp tránh vướng chính sách thực thi file `npm.ps1`. Trên macOS/Linux có thể dùng `npm`.

Máy hiện tại đã có Node.js portable trong `.tools/node-v24.23.0-win-x64/`. Script `scripts/run.ps1` tự tìm runtime portable này. Thư mục `.tools/` được bỏ qua khi đưa mã nguồn lên Git. Khi chuyển mã nguồn sang máy khác, cài Node.js theo hướng dẫn trên.

## 3. Cài dependencies và chạy local

Mở PowerShell tại thư mục dự án.

```powershell
cd D:\examStudio
npm.cmd ci
npm.cmd run dev
```

Mở địa chỉ sau trong trình duyệt.

```text
http://127.0.0.1:5173/
```

Giữ terminal đang chạy trong lúc sử dụng app. Nhấn `Ctrl+C` trong terminal để dừng máy chủ local.

Trên máy hiện tại, có thể chạy biến thể web bằng script bên dưới. Script dùng Node portable nếu có và cài dependencies bằng `npm ci` khi thư mục `node_modules/` chưa tồn tại.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/run.ps1 dev
```

Các tác vụ khác cũng có thể chạy qua script.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/run.ps1 install
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/run.ps1 test
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/run.ps1 build
```

Nếu máy chưa có Node và `node`/`npm` chưa được nhận diện, cài Node.js rồi mở lại terminal. Kết nối Internet cần thiết cho lần tải dependencies. Font và thư viện được đóng gói cùng app sau khi build.

App cần được mở qua máy chủ HTTP local hoặc hosting HTTPS để dùng các API trình duyệt. Chạy bằng địa chỉ ở trên thay vì mở trực tiếp `index.html` bằng đường dẫn `file://`.

## 4. Build và chia sẻ

Tạo bản phát hành tĩnh.

```powershell
npm.cmd run build
```

Kết quả nằm trong `dist/`. Có thể kiểm tra bản build bằng lệnh sau sau khi đã dừng máy chủ dev đang dùng cổng 5173.

```powershell
npm.cmd run preview
```

Mở lại `http://127.0.0.1:5173/`. Script portable tương ứng là `powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/run.ps1 preview`.

Để chia sẻ bằng link, đưa toàn bộ nội dung `dist/` lên dịch vụ hosting tĩnh có HTTPS. Cấu hình build là `npm ci` rồi `npm run build`, thư mục đầu ra là `dist`. Nếu dịch vụ có lựa chọn phiên bản Node, chọn Node.js 24. Đường dẫn asset tương đối cho phép đặt app trong thư mục con.

Để gửi mã nguồn cho người quen tự chạy, gửi các file nguồn, `public/`, `scripts/`, `package.json`, `package-lock.json`, `tsconfig.json`, `vite.config.ts` và README này. Họ cài Node.js và làm theo mục 3. `node_modules/` và `.tools/` có thể được tải lại trên máy nhận.

Mỗi người mở link sẽ có dữ liệu riêng trong trình duyệt của họ. Việc chia sẻ link app và việc chia sẻ ngân hàng câu hỏi là hai thao tác riêng. Muốn dùng chung câu hỏi, gửi thêm file JSON để người nhận tự nạp.

## 5. Chuẩn bị tài liệu và tạo JSON bằng AI chat

Bạn có thể dùng AI chat bất kỳ có khả năng đọc tài liệu và xuất văn bản hoặc file JSON.

1. Tìm tài liệu môn cần ôn, chẳng hạn giáo trình, slide, đề cương, ghi chú, bài tập hoặc đề kiểm tra mẫu. Chọn phần nội dung muốn ôn.
2. Đưa tài liệu vào AI chat dưới dạng file PDF, ảnh, văn bản hoặc đường dẫn mà AI đó đọc được.
3. Yêu cầu AI đọc và xác định các chủ đề, kiến thức trọng tâm cùng dạng bài trong tài liệu. Với tài liệu khó đọc, kiểm tra lại công thức và đoạn code AI đã trích xuất.
4. Nêu rõ số câu, phạm vi, ngôn ngữ, độ khó và kiểu câu mong muốn. Có thể yêu cầu câu bám sát tài liệu, câu biến thể hoặc bài vận dụng kiến thức từ tài liệu.
5. Gửi chuẩn JSON ở mục 6 hoặc dùng prompt ở mục 8. Với câu tính toán có thể thay số, dùng quy tắc câu động ở mục 7.
6. Yêu cầu AI kiểm tra lại đáp án, giải thích và tạo file `.json` mã hóa UTF-8 để tải về. Nếu AI chỉ xuất văn bản, sao chép phần JSON vào trình soạn thảo và lưu với đuôi `.json`.
7. Mở **Ngân hàng**, mở dialog **Chọn môn học**, bấm **+** để tạo môn nếu cần. Sau đó đóng dialog, chọn **Nạp JSON**, chọn môn có sẵn và file vừa tải.
8. Trong **Cách nạp**, chọn **Thêm** (mặc định) hoặc **Ghi đè**. Bấm **Kiểm tra JSON**, xem số câu và chủ đề, rồi bấm **Nạp câu hỏi**. Khi ghi đè, dialog hiển thị tên môn và số câu, số chủ đề cũ và mới. Chỉ khi bạn bấm **Xác nhận ghi đè**, ngân hàng của môn đã chọn mới được thay. Bấm **Hủy** để quay về nội dung JSON đang nhập.
9. Xem trước một số câu trong **Ngân hàng**, đối chiếu đáp án với tài liệu, sau đó sang **Tạo đề** để bắt đầu.

AI có thể tạo đáp án hoặc giải thích sai. Bước kiểm tra JSON của app xác minh cấu trúc dữ liệu và biểu thức được hỗ trợ. Bạn cần đối chiếu nội dung chuyên môn với tài liệu đã dùng.

Khi muốn AI tạo biến thể, hãy nêu rõ điều được phép thay đổi, ví dụ thay số liệu, đổi tình huống hoặc thêm bài vận dụng. Nếu cần bám sát đề cương, yêu cầu AI ghi nhận phần còn thiếu dữ kiện trước khi tạo câu hỏi.

## 6. Chuẩn JSON của ngân hàng câu hỏi

Định dạng gốc là **một mảng các đối tượng câu hỏi**, chứa ít nhất một câu. Mỗi câu có một đáp án đúng. Mỗi lần nạp tối đa **20 MB và 10.000 câu**, mỗi câu có **2–12 đáp án**.

App cũng nhận file dạng `{ "title": "Tên đề", "questions": [...] }`. Ví dụ câu có `type: "single_choice"`, `options: [{"label":"A","text":"…"},{"label":"B","text":"…"}]` và `correct_answer: "B"`. Khi nạp, app tìm đáp án đúng theo nhãn, kể cả khi các lựa chọn xuất hiện khác thứ tự A, B, C, D. Nếu thiếu `topic`, app dùng các `tags` để tạo nhãn chủ đề. Thời gian làm bài được đặt trong màn hình **Tạo đề** và điểm được tính theo số câu đúng.

```json
[
  {
    "id": "ctdl-binary-search-001",
    "topic": "Tìm kiếm",
    "difficulty": "medium",
    "question": "Độ phức tạp thời gian của tìm kiếm nhị phân trên mảng đã sắp xếp là gì?",
    "code": "",
    "image": "",
    "imageCaption": "",
    "options": ["O(n)", "O(log n)", "O(n²)", "O(1)"],
    "answer": 1,
    "explanation": "Mỗi bước loại bỏ một nửa không gian tìm kiếm, nên số bước tăng theo logarit của số phần tử."
  }
]
```

| Trường | Bắt buộc | Ý nghĩa |
| --- | --- | --- |
| `question` | Có | Chuỗi chứa nội dung câu hỏi |
| `options` | Có | Mảng từ 2 đến 12 chuỗi đáp án có nội dung |
| `answer` | Có | Số nguyên là vị trí đáp án đúng, **bắt đầu từ 0** |
| `id` | Tùy chọn | Mã trong tài liệu, ứng dụng tự cấp mã mới khi nạp |
| `topic` | Tùy chọn | Chủ đề, mặc định là `Chủ đề chung` |
| `difficulty` | Tùy chọn | `easy`, `medium` hoặc `hard`, mặc định là `medium` |
| `code` | Tùy chọn | Đoạn code thuần văn bản, xuống dòng bằng `\n` trong chuỗi JSON |
| `image` | Tùy chọn | URL HTTP/HTTPS hoặc Data URI base64 PNG, JPEG, WebP, GIF |
| `imageCaption` | Tùy chọn | Chú thích ảnh |
| `codeBlocks` | Tùy chọn | Đối tượng chứa `code1` và/hoặc `code2`, mỗi giá trị là một đoạn code thuần văn bản |
| `images` | Tùy chọn | Đối tượng chứa `image1` và/hoặc `image2`. Mỗi ảnh có `src` và `caption` tùy chọn |
| `contentVersion` | Tùy chọn | Ứng dụng ghi giá trị `1` khi dùng định dạng nội dung mới |
| `explanation` | Khuyến khích | Giải thích vì sao đáp án đúng, có thể trình bày các bước tính |
| `dynamic.vars` | Tùy chọn | Mảng khai báo biến cho câu động, xem mục 7 |

Ví dụ `answer: 0` là A, `answer: 1` là B, `answer: 2` là C. Hãy để nội dung đáp án trong `options` ở dạng chuỗi. Khi trộn đáp án, app tự cập nhật vị trí đáp án đúng.

Trong thân câu, đáp án hoặc giải thích, dùng `[[code1]]`, `[[code2]]`, `[[image1]]` và `[[image2]]` để đặt code/ảnh ở vị trí mong muốn. Đặt dấu gạch chéo ngược trước ký hiệu để hiển thị ký hiệu như văn bản. Công thức dùng `\(...\)` trong dòng hoặc `\[...\]` trên dòng riêng, hỗ trợ phân số, căn, số mũ, chỉ số và các ký hiệu phổ biến. Trong chuỗi JSON, viết dấu gạch chéo ngược thành `\\`. Dialog **Thêm câu hỏi** và **Sửa câu hỏi** có menu chèn công thức, ký tự và xem trước.

Mỗi lần nạp là thêm câu mới vào môn đã chọn, kể cả khi file có mã câu trùng. Chỉnh sửa câu đã có bằng giao diện Ngân hàng để giữ đúng câu cần sửa.

Hộp nạp chỉ chọn môn có sẵn. Tạo, sửa, gộp hoặc xóa môn được thực hiện trong dialog quản lý tại Ngân hàng.

Để hiển thị ảnh ổn định khi dùng local, ưu tiên Data URI hoặc URL ảnh có thể truy cập trực tiếp. Ảnh từ URL cần kết nối mạng khi tải. Đường dẫn file như `D:\anh.png` cần được chuyển thành Data URI hoặc URL trước khi đưa vào JSON.

## 7. Câu hỏi động

Câu động khai báo biến trong `dynamic.vars` theo thứ tự. Dùng `{{biểu_thức}}` trong `question`, `options`, `code`, `explanation` hoặc `imageCaption`. Biến mới có thể dùng các biến đã khai báo trước đó.

```json
[
  {
    "id": "memory-dynamic-001",
    "topic": "Bộ nhớ",
    "difficulty": "easy",
    "dynamic": {
      "vars": [
        "n = randInt(3, 8)",
        "bytes = n * 4"
      ]
    },
    "question": "Mảng {{n}} phần tử i32 chiếm bao nhiêu byte?",
    "options": ["{{bytes}} byte", "{{bytes + 4}} byte", "{{n}} byte", "{{n * 2}} byte"],
    "answer": 0,
    "explanation": "Mỗi i32 chiếm 4 byte. Tổng dung lượng là {{n}} × 4 = {{bytes}} byte."
  }
]
```

Ở ví dụ này, đáp án đúng luôn ở vị trí 0 trong template. Giá trị của `answer` là số nguyên cố định. Công thức tạo ra nội dung đáp án đúng và các đáp án nhiễu. Cần chọn miền giá trị để các đáp án vẫn khác nhau với mọi số liệu sinh ra.

Các biểu thức được hỗ trợ gồm các nhóm sau.

- Số, chuỗi, boolean, mảng, tên biến và truy cập phần tử bằng chỉ số, ví dụ `values[0]` hoặc `values.length`.
- Phép tính `+`, `-`, `*`, `/`, `%`, `**`, phép so sánh, toán tử logic và biểu thức điều kiện `điều_kiện ? giá_trị_1 : giá_trị_2`.
- `randInt(min, max)` sinh số nguyên, tính cả hai đầu. `randChoice([2, 4, 8])` chọn một phần tử trong mảng có phần tử.
- `Number(value)`, `String(value)`, `Math.PI`, `Math.E`.
- `Math.abs`, `Math.ceil`, `Math.floor`, `Math.round`, `Math.sqrt`, `Math.cbrt`, `Math.pow`, `Math.min`, `Math.max`, `Math.log`, `Math.log2`, `Math.log10`, `Math.exp`, `Math.sin`, `Math.cos`, `Math.tan`, `Math.trunc`, `Math.sign`.
- `value.toFixed(2)` với số chữ số thập phân từ 0 đến 20, và `value.toString(2)` với cơ số từ 2 đến 36.

Mỗi khai báo có dạng `tenBien = bieuThuc`. Mỗi câu có tối đa 50 dòng khai báo. Một biểu thức dài tối đa 2.000 ký tự và có giới hạn độ phức tạp. Các dòng trống và dòng bắt đầu bằng `//` được bỏ qua. Nếu số liệu sinh ra khiến đáp án bị trùng hoặc nội dung bị rỗng, app báo lỗi và yêu cầu sửa template.

Hãy dùng `randInt` và `randChoice` để sinh ngẫu nhiên. Bộ thực thi chấp nhận tập biểu thức ở trên. Các lệnh JavaScript như vòng lặp, khai báo hàm, `eval`, truy cập DOM, `fetch` hoặc gọi hàm tùy ý sẽ bị từ chối.

Khi bấm bắt đầu, app sinh số liệu và lưu bản chụp của đề. Mở lại bài hoặc xem lịch sử sẽ giữ nguyên số liệu đó. Nút **Sinh lại mẫu** trong ngân hàng chỉ đổi phần xem trước.

## 8. Prompt để gửi AI chat

Thay các phần trong ngoặc vuông rồi gửi cùng tài liệu. Có thể gửi prompt này sau khi AI đã đọc các file bạn cung cấp.

```text
Hãy đọc hiểu toàn bộ tài liệu tôi gửi về môn [TÊN MÔN], tập trung vào [CHỦ ĐỀ / CHƯƠNG].

Trước tiên, tóm tắt phạm vi kiến thức và những chỗ thiếu dữ kiện hoặc khó đọc. Sau khi phạm vi rõ ràng, hãy tạo ngân hàng [SỐ CÂU] câu hỏi trắc nghiệm bằng tiếng Việt để tôi nạp vào Exam Studio.

Yêu cầu nội dung
- Tỷ lệ độ khó là [ví dụ 30% dễ, 50% trung bình, 20% khó].
- Kiểu câu mong muốn là [bám sát tài liệu / biến thể bài tập / vận dụng kiến thức / kết hợp].
- Bám phạm vi kiến thức trong tài liệu và mục tiêu ôn tập tôi nêu.
- Nếu cần giả định, ghi giả định ngay trong câu hỏi để câu đủ dữ kiện.
- Mỗi câu có đúng một đáp án đúng và 4 đáp án khác nhau, hợp lý.
- Có giải thích đủ để hiểu cách làm. Đối chiếu đáp án với tài liệu trước khi xuất.
- Dùng topic nhất quán theo các chủ đề thật trong tài liệu.
- Với câu lấy trực tiếp từ tài liệu, có thể ghi trang hoặc mục tham khảo trong explanation nếu xác định được chính xác.
- [Nếu cần] Tạo [SỐ CÂU] câu động cho các bài tính toán phù hợp. Những câu còn lại là câu tĩnh.

Chuẩn đầu ra
- Một file JSON mã hóa UTF-8, tên [ten-mon]-questions.json.
- Cấp ngoài cùng là một mảng các đối tượng câu hỏi.
- Mỗi câu có topic, difficulty, question, options, answer, explanation.
- difficulty chỉ nhận "easy", "medium", "hard".
- options là mảng 4 chuỗi, answer là số nguyên từ 0 đến 3 tính từ vị trí 0.
- Các trường tùy chọn gồm code, image, imageCaption.
- code là chuỗi, dùng escape JSON đúng cho xuống dòng và dấu nháy.
- Nếu không có ảnh, để image và imageCaption là chuỗi rỗng hoặc bỏ hai trường đó.
- Trường id có thể bỏ qua vì ứng dụng sẽ tự cấp mã khi nạp. Chỉ xuất các câu tôi muốn thêm mới.

Chuẩn câu động của Exam Studio
- Thêm "dynamic": {"vars": ["n = randInt(3, 8)", "ans = n * 4"]}.
- Dùng {{n}}, {{ans}} hoặc {{ans + 4}} trong question/options/code/explanation/imageCaption.
- Các biến khai báo theo thứ tự. answer vẫn là số nguyên cố định, chỉ nội dung đáp án thay theo biến.
- Dùng phép tính cơ bản, randInt(min, max), randChoice([...]), Math.floor/ceil/round/abs/min/max/pow/sqrt, Number hoặc toFixed khi cần.
- Tránh vòng lặp, hàm tự định nghĩa, truy cập trình duyệt hoặc gọi API.
- Tự kiểm tra đáp án đúng, tính hợp lệ của đề và tính khác nhau của các lựa chọn trên toàn miền số liệu. Nếu không bảo đảm được, tạo câu tĩnh.

Trước khi xuất file, kiểm tra JSON hợp lệ, chỉ số answer đúng, giải thích khớp với đáp án, câu hỏi đủ dữ kiện và tổng số câu đúng yêu cầu.

Hãy tạo file .json để tôi tải xuống. Nếu môi trường chat không tạo được file, xuất duy nhất nội dung mảng JSON trong một khối mã để tôi lưu lại.
```

Nếu muốn bổ sung câu từ tài liệu mới, yêu cầu AI chỉ xuất các câu cần thêm. Nếu muốn chỉnh một câu đã có, mở **Sửa câu hỏi** trong Ngân hàng.

## 9. Cách sử dụng app

Bản 0.4.0 có các thao tác sau.

- **Chọn môn học** dùng chung dialog với thanh tìm kiếm và nút **Bộ lọc**. Bộ lọc hỗ trợ A → Z, Z → A và ngày tạo tăng/giảm dần. Chỉ Ngân hàng có nút **+**, sửa tên và thùng rác.
- **Sửa tên** gợi ý các tên gần giống khi nhập. Chọn tên có sẵn để gộp hoặc nhập tên mới để đổi tên. Gộp môn giữ tất cả câu, giữ khóa SQLite và liên kết lượt làm với môn đích. Đề và tên đã hiển thị trong từng lượt làm vẫn là bản chụp cũ.
- **Xóa môn** hiện số chủ đề và câu hỏi. Sau khi đồng ý, nhập đúng tên môn để xác nhận lần nữa. Tên trong lời dẫn có thể chọn và sao chép.
- **Chủ đề** có dialog cùng cách tìm và sắp xếp. Có thể thêm chủ đề trống, sửa/gộp, xóa và tick nhiều chủ đề để lọc câu thuộc ít nhất một mục đã chọn. Xóa chủ đề sẽ xóa các câu trong chủ đề đó sau khi xác nhận.
- **Xóa câu hỏi** hỏi lại trước khi xóa. Tick **Không hiện lại** để bỏ cảnh báo cho các lần sau. Có thể bật lại trong **Cài đặt và dữ liệu**.
- **Cài đặt và dữ liệu** chứa tùy chọn nhớ thời gian riêng cho mỗi chế độ và bật/tắt xác nhận xóa câu. Mặc định giao diện sáng. Các lựa chọn giao diện đã lưu được tôn trọng.
- **Lịch sử** lọc theo môn qua dialog chọn nhanh và theo Thi thử/Luyện tập.
- **Tạo đề** chọn môn và cấu hình lượt làm. Nạp JSON thực hiện tại Ngân hàng.

1. **Ngân hàng** cho phép tìm theo câu hỏi, code, chủ đề và giải thích, lọc chủ đề và độ khó, xem đáp án và xuất câu hỏi ra JSON.
2. **Tạo đề** cho phép chọn số câu nhanh hoặc phân bố theo chủ đề/độ khó. Các nhóm chồng nhau được chọn sao cho mỗi câu xuất hiện một lần. App sẽ báo nếu thiếu câu để đáp ứng đầy đủ cấu hình.
3. **Thi thử** cho xem kết quả sau khi nộp bài. **Luyện tập** cho xem kết quả từng câu sau khi chọn đáp án và khóa lựa chọn đó.
4. Đặt thời gian từ 0 đến 600 phút. Giá trị 0 là không giới hạn. Đồng hồ bài có giới hạn tiếp tục chạy khi rời màn hình, đóng tab hoặc tải lại.
5. Câu trả lời, cờ đánh dấu và vị trí câu được lưu sau mỗi thao tác. Khi mở lại app, bài đang làm được tiếp tục. Khi app hoạt động trở lại sau thời điểm hết giờ, bài được nộp với thời điểm hết hạn.
6. Dùng `1–9` để chọn các đáp án tương ứng, `←` và `→` để chuyển câu. Dùng nút A−/A+ để chỉnh cỡ chữ. Trên điện thoại, mở **Danh sách câu** để điều hướng và lọc các câu.
7. Sau khi nộp, xem điểm trên thang 10, số câu đúng/sai/bỏ trống và lời giải. Mở lại bài từ **Lịch sử**.

## 10. Sao lưu và chuyển thiết bị

Mở biểu tượng **Cài đặt và dữ liệu** ở góc trên, chọn **Xuất bản sao lưu**. File sao lưu chứa ngân hàng câu hỏi, lịch sử và bài đang làm. Trên máy đích, chọn **Khôi phục từ file**, kiểm tra thông tin rồi xác nhận thay dữ liệu. Bạn cũng có thể sao chép file `exam-studio.sqlite3` sau khi đã đóng ứng dụng desktop.

Ở bản web, dữ liệu gắn với hồ sơ trình duyệt và địa chỉ app. `localhost`, `127.0.0.1`, các cổng khác nhau và tên miền hosting có vùng lưu trữ riêng. Hãy dùng nhất quán `http://127.0.0.1:5173/` khi chạy bản web local. Xuất bản sao lưu trước khi đổi địa chỉ, đổi trình duyệt hoặc xóa dữ liệu trình duyệt.

Nút **Xuất JSON** trong ngân hàng chỉ xuất câu hỏi của môn đang chọn. Muốn mang theo lịch sử và bài đang làm, dùng **Xuất bản sao lưu** trong cài đặt.

## 11. Kiểm tra và cấu trúc mã nguồn

```powershell
npm.cmd test
npm.cmd run build
```

Các kiểm tra tập trung vào cấu trúc JSON, biểu thức câu động, phân bổ nhóm chồng nhau, trộn đáp án, chấm điểm, khôi phục bản sao lưu và luồng UI với DOM/IndexedDB mô phỏng. Có kiểm tra tải lại bài, hết giờ và thao tác đồng thời ở hai tab. Build kiểm tra TypeScript trước khi tạo `dist/`.

```text
examStudio/
  index.html
  src/
    main.ts          Giao diện, thao tác, điều hướng và đồng hồ
    style.css        Màu, typography, responsive và chuyển động
    engine.ts        Kiểm tra JSON, câu động, tạo đề và chấm điểm
    storage.ts       Kết nối lưu trữ desktop và web
    types.ts         Các kiểu dữ liệu chung
  desktop/           Electron, IPC và SQLite
  public/            Logo được phục vụ cùng app
  images/            Logo gốc người dùng cung cấp
  scripts/run.ps1    Chạy bằng Node portable hoặc Node đã cài
  tests/             Kiểm tra logic
  package.json
  package-lock.json
  start.cmd
  CSE_Exam_Studio.html  File mẫu tham chiếu ban đầu
```

## 12. Xử lý lỗi thường gặp

| Hiện tượng | Cách xử lý |
| --- | --- |
| `node` hoặc `npm` chưa được nhận diện | Cài Node.js 24 LTS, mở lại terminal, hoặc dùng script với runtime portable hiện có |
| `npm.ps1 cannot be loaded` | Dùng lệnh `npm.cmd` trong PowerShell |
| Không cài được dependencies | Kiểm tra kết nối mạng và truy cập npm registry, chạy lại `npm.cmd ci` |
| Cổng 5173 đang được dùng | Dừng phiên dev/preview cũ bằng Ctrl+C rồi chạy lại |
| JSON sai cú pháp | Yêu cầu AI sửa dấu phẩy/nháy/ngoặc, xuất mảng JSON chuẩn, lưu UTF-8 |
| `answer` không hợp lệ | Dùng số nguyên từ 0 đến `options.length - 1` |
| Câu động báo lỗi | Kiểm tra thứ tự khai báo biến và tập hàm được hỗ trợ ở mục 7 |
| Thiếu câu cho nhóm | Giảm số lượng hoặc nới bộ lọc, xét cả các nhóm dùng chung nguồn câu |
| Dữ liệu biến mất sau khi đổi link | Mở đúng địa chỉ đã dùng hoặc khôi phục bản sao lưu |
| Không lưu được dữ liệu | Kiểm tra dung lượng và quyền lưu dữ liệu của trình duyệt, xuất sao lưu nếu còn truy cập được |
| Ảnh không hiện | Kiểm tra URL có truy cập trực tiếp được hay dùng Data URI hợp lệ |

Các hướng phát triển tiếp theo gồm luyện lại câu sai và lưu cấu hình đề.
#   E x a m - S t u d i o  
 