# Định dạng câu hỏi Exam Studio

## Chuẩn JSON của ngân hàng câu hỏi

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
| `dynamic.vars` | Tùy chọn | Mảng khai báo biến cho câu động, xem [Câu hỏi động](#câu-hỏi-động) |

Ví dụ `answer: 0` là A, `answer: 1` là B, `answer: 2` là C. Hãy để nội dung đáp án trong `options` ở dạng chuỗi. Khi trộn đáp án, app tự cập nhật vị trí đáp án đúng.

Trong thân câu, đáp án hoặc giải thích, dùng `[[code1]]`, `[[code2]]`, `[[image1]]` và `[[image2]]` để đặt code/ảnh ở vị trí mong muốn. Đặt dấu gạch chéo ngược trước ký hiệu để hiển thị ký hiệu như văn bản. Công thức dùng `\(...\)` trong dòng hoặc `\[...\]` trên dòng riêng, hỗ trợ phân số, căn, số mũ, chỉ số và các ký hiệu phổ biến. Trong chuỗi JSON, viết dấu gạch chéo ngược thành `\\`. Dialog **Thêm câu hỏi** và **Sửa câu hỏi** có menu chèn công thức, ký tự và xem trước.

Mỗi lần nạp là thêm câu mới vào môn đã chọn, kể cả khi file có mã câu trùng. Chỉnh sửa câu đã có bằng giao diện Ngân hàng để giữ đúng câu cần sửa.

Hộp nạp chỉ chọn môn có sẵn. Tạo, sửa, gộp hoặc xóa môn được thực hiện trong dialog quản lý tại Ngân hàng.

Để hiển thị ảnh ổn định khi dùng local, ưu tiên Data URI hoặc URL ảnh có thể truy cập trực tiếp. Ảnh từ URL cần kết nối mạng khi tải. Đường dẫn file như `D:\anh.png` cần được chuyển thành Data URI hoặc URL trước khi đưa vào JSON.

## Câu hỏi động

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
