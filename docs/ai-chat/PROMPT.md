# Prompt tạo câu hỏi cho Exam Studio

Hãy đọc các tài liệu ôn tập tôi gửi trong cuộc trò chuyện này. Dùng `questions.example.json` để hiểu cấu trúc đầu ra. Nội dung câu hỏi phải dựa vào tài liệu ôn tập của tôi. File mẫu chỉ minh họa định dạng.

- Môn học: [điền tên môn]
- Chủ đề hoặc phạm vi: [điền tên chương, tên file, trang hoặc phần cần ôn]
- Số câu: [ví dụ 15]
- Ngôn ngữ: [ví dụ tiếng Việt]
- Độ khó: [ví dụ 5 dễ, 7 vừa, 3 khó]
- Kiểu câu: [bám sát bài giảng / biến thể bài tập / vận dụng / kết hợp]
- Câu động: [mặc định không. Nếu cần, tôi sẽ gửi thêm quy tắc câu động của Exam Studio]

Yêu cầu về nội dung:

1. Ưu tiên kiến thức trong phạm vi đã chọn. Với câu biến thể, có thể đổi số liệu hoặc tình huống nhưng phải tự giải lại theo dữ kiện mới.
2. Mỗi câu có duy nhất một đáp án đúng. Các lựa chọn rõ ràng và khác nhau. Giải thích vì sao đáp án đúng bằng một hoặc vài câu.
3. Nếu tài liệu thiếu dữ kiện, bị mờ hoặc không đọc được, hãy hỏi lại trước khi tạo. Với câu động, chỉ dùng cú pháp trong quy tắc tôi cung cấp và kiểm tra nhiều bộ giá trị để phát hiện đáp án trùng hoặc biểu thức lỗi.

Yêu cầu về JSON:

- Đầu ra là một mảng JSON. Mỗi câu gồm `topic`, `difficulty`, `question`, `options`, `answer`, `explanation`.
- `difficulty` dùng `easy`, `medium` hoặc `hard`. `options` là mảng chuỗi, mặc định 4 lựa chọn. `answer` là chỉ số nguyên bắt đầu từ 0. Ví dụ đáp án B có `answer: 1`.
- Exam Studio tự cấp mã khi nhập. Bỏ trường `id`. Nếu cần đoạn code, thêm `code` dưới dạng chuỗi JSON với xuống dòng `\n`.
- Kiểm tra lại số câu, đáp án và cú pháp JSON. Dùng dấu ngoặc kép, bỏ comment và dấu phẩy cuối. In đầy đủ mọi câu, kể cả khi số câu nhiều.
- Nếu tạo được file, trả `questions.json` mã hóa UTF-8 để tôi tải. Nếu chỉ trả được văn bản, trả phần JSON đầy đủ để tôi lưu thành file. Phần nội dung file chỉ gồm mảng JSON.
