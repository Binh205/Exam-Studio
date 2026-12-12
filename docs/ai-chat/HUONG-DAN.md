# Tạo câu hỏi bằng AI chat và nạp vào Exam Studio

1. Mở AI chat bạn đang dùng, chẳng hạn ChatGPT, Gemini hoặc Claude. Dùng tài khoản và gói chat hiện tại. Khả năng đọc tệp phụ thuộc vào dịch vụ và gói của bạn.
2. Đính kèm tài liệu muốn ôn, ví dụ slide bài giảng, giáo trình, bài tập, đề mẫu hoặc đề đã thi. Nếu chat không đọc được định dạng gốc, dùng bản PDF, ảnh rõ nét hoặc dán đoạn văn bản cần ôn.
3. Mở [PROMPT.md](PROMPT.md), điền môn, phạm vi, số câu và độ khó. Dán nội dung vào ô chat hoặc lưu rồi đính kèm bản prompt đã chỉnh. Gửi kèm [questions.example.json](questions.example.json). Nếu chat không nhận tệp `.json`, dán nội dung mẫu ngay sau prompt. Các câu trong mẫu minh họa cấu trúc.
4. Gửi yêu cầu. Kiểm tra câu hỏi, đáp án và lời giải với tài liệu nguồn. Nếu kết quả bị cắt hoặc sai, yêu cầu AI sửa và trả lại **mảng JSON đầy đủ**, có thể chia việc tạo thành các lô nhỏ hơn.
5. Tải file `questions.json` AI trả về. Nếu chỉ có đoạn văn bản, sao chép phần từ `[` đến `]` vào trình soạn thảo và lưu UTF-8 với tên `questions.json`. Nếu AI bọc kết quả trong khối Markdown, bỏ hai dòng chứa dấu backtick khi lưu file.
6. Vào **Ngân hàng → Nạp JSON**, chọn môn đã có và file kết quả. Chọn **Thêm**, bấm **Kiểm tra JSON**, xem lại số câu và chủ đề rồi **Nạp câu hỏi**. Nếu chưa có môn, tạo môn từ hộp thoại chọn môn trong Ngân hàng trước.
7. Mở vài câu trong Ngân hàng để đối chiếu đáp án, sau đó sang **Tạo đề** và chọn số câu, chủ đề, thời gian hoặc chế độ luyện tập như bình thường.

Bạn có thể nạp `questions.example.json` vào một môn thử để kiểm tra quy trình. Khi ôn thật, dùng file kết quả do AI tạo từ tài liệu của bạn. Với câu động, mở mục **Chuẩn JSON** từ README trên GitHub và gửi thêm phần **Câu hỏi động** cho AI để dùng đúng cú pháp.
