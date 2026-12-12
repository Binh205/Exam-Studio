# Thư viện tài liệu và tạo câu hỏi bằng AI

Ngày đề xuất: **13/12/2026**. Trạng thái: **thiết kế để duyệt, chưa triển khai**. Áp dụng cho Exam Studio desktop Tauri/Rust/SQLite hiện có; không yêu cầu Docker, máy chủ riêng, Python hoặc Node.js trên máy người dùng.

## 1. Hướng đi đề xuất

Thêm một trang **Thư viện tài liệu**, dùng chung môn và chủ đề với Ngân hàng. Người dùng chọn file, phân loại, mở đọc và chọn một phần tài liệu để tạo câu hỏi. File ở ổ đĩa; SQLite lưu danh mục, liên kết và trạng thái. Thư viện vẫn dùng được offline khi chưa kết nối AI.

Dùng bộ mẫu để hỗ trợ người dùng tạo câu hỏi qua AI chat. Khi có Thư viện, app có thể lấy môn và chủ đề đang chọn để điền prompt. Người dùng tự gửi tài liệu, tải kết quả JSON và nhập Ngân hàng.

## 2. Tổ chức tài liệu và giao diện

Thêm mục **Thư viện** vào thanh điều hướng. Màn hình gồm thanh chọn môn bằng dialog dùng chung, bộ lọc nhiều chủ đề, ô tìm tên tài liệu, lọc loại file và sắp xếp tên/ngày thêm. Hiển thị dạng danh sách mặc định để nhìn được nhiều file; ảnh có thumbnail nếu tạo được. Không làm cây thư mục nhiều cấp ở bản đầu.

Mỗi tài liệu thuộc **một môn**, có thể gắn **không hoặc nhiều chủ đề** của môn đó. Nhóm **Chưa phân loại** chứa tài liệu chưa gắn chủ đề; một giáo trình dùng cho nhiều chương không phải sao chép nhiều lần. Chưa thêm bộ danh mục môn/chủ đề độc lập hoặc tag tự do thứ hai.

| Vị trí | Nội dung và thao tác |
| --- | --- |
| Thanh đầu trang | Chọn môn, tìm tên, lọc chủ đề/loại file, sắp xếp, **Thêm tài liệu** |
| Danh sách | Checkbox, tên, loại, dung lượng, chủ đề, ngày thêm, trạng thái file |
| Chi tiết bên cạnh | Ghi chú, tên file gốc, vị trí lưu, trạng thái đọc nội dung, nguồn câu hỏi liên quan |
| Thanh chọn nhiều file | **Chuẩn bị cho AI**, đổi chủ đề, chuyển vào thùng rác |
| Menu từng file | Mở, mở vị trí, sửa tên hiển thị/ghi chú, gắn chủ đề, chọn lại file bị mất |

Giữ quy định đã có: **chỉ thêm/sửa/xóa/gộp môn và chủ đề trong Ngân hàng**. Dialog ở Thư viện chỉ chọn và lọc; thiếu môn/chủ đề thì có liên kết chuyển sang Ngân hàng để quản lý. Trong Ngân hàng thêm lối tắt **Tài liệu liên quan**, mở Thư viện với môn/chủ đề đã chọn.

Giữ palette logo hiện tại (navy/teal, light/dark). Dùng màu trung tính cho file bình thường, amber cho thiếu file/chưa đọc được, đỏ cho thao tác xóa/lỗi. Trạng thái luôn có chữ/icon, không chỉ dùng màu. Chuyển trang/drawer ngắn khoảng 150–200 ms; có hỗ trợ giảm chuyển động. Lưu bộ lọc gần nhất theo màn hình, không tự gửi tài liệu khi chọn checkbox.

## 3. File được lưu ở đâu?

**Mặc định: sao chép vào thư viện do app quản lý.** Người dùng đổi chỗ hoặc xóa file gốc thì bản trong Exam Studio vẫn còn. SQLite không chứa toàn bộ PDF/ảnh dưới dạng BLOB.

Ví dụ bố cục, tên file là chi tiết nội bộ và không bắt người dùng ghi nhớ:

```text
<thư mục dữ liệu đã chọn>/
  exam-studio.sqlite3
  Library/
    subjects/<subject-id>/assets/<asset-id>.pdf
  Cache/
    document-previews/
    extracted-text/
```

Tên hiển thị, tên file gốc, môn/chủ đề và SHA-256 nằm trong SQLite. ID số nguyên tự tăng, unique, không tái sử dụng sau xóa; tên môn/chủ đề đổi không làm đổi đường dẫn vật lý. Nội dung file là bản chụp; sửa tài liệu nguồn không âm thầm thay bản đã dùng sinh câu hỏi.

Có tùy chọn nâng cao **Liên kết file tại chỗ** để dùng kho sẵn có hoặc file lớn. App chỉ lưu đường dẫn tuyệt đối; nếu ổ tháo ra/file đổi chỗ thì báo **Không tìm thấy**, cho chọn lại và so sánh checksum. Không xóa file gốc khi gỡ liên kết. Màn hình thêm tài liệu phải nói rõ đang **Sao chép** hay **Liên kết**.

Cho cấu hình thư mục thư viện chung và, ở phần nâng cao của từng môn, thư mục riêng nếu cần. Không mặc định tạo thêm root ngoài thư mục dữ liệu. Khi đổi root: kiểm tra quyền/dung lượng → sao chép → kiểm tra checksum → cập nhật tham chiếu → giữ bản cũ cho đến khi xác nhận. Nếu một môn dùng root riêng, màn hình đổi thư mục dữ liệu phải liệt kê root đó và cho chọn giữ hoặc chuyển, không báo đã chuyển tất cả khi chỉ chuyển SQLite.

Thêm nhiều file qua picker/kéo thả; nhập cả thư mục là bước mở rộng. So sánh hash nội dung để phát hiện trùng, cho gắn thêm chủ đề vào tài liệu đã có. Không tự nhân đôi file chỉ vì người dùng nhập lại cùng file. Bản đầu không cần deduplicate vật lý giữa nhiều môn để tránh phức tạp quyền xóa và sao lưu.

## 4. Mở đọc và chuẩn bị nội dung

| Loại file | Bản thư viện đầu tiên | Bước tạo câu hỏi bằng AI |
| --- | --- | --- |
| PDF | Lưu và mở bằng trình PDF mặc định | Chọn trang nếu bộ đọc hỗ trợ; nếu chưa hỗ trợ, xuất nguyên file và nói rõ phạm vi là yêu cầu trong prompt |
| TXT, MD | Lưu/mở mặc định; preview văn bản có thể bổ sung sau | Đọc text có giới hạn, chọn đoạn/chương, giữ chỉ dẫn vị trí |
| PNG, JPG, WebP | Lưu/mở ứng dụng ảnh mặc định | Gửi đúng ảnh đã chọn khi model hỗ trợ ảnh; OCR là tùy chọn riêng |
| DOCX, PPTX, XLSX và loại khác | Lưu và mở mặc định nếu máy có ứng dụng phù hợp | Chỉ cho gửi khi adapter/model hỗ trợ hoặc người dùng chuyển định dạng; không hứa mọi file đều đọc được |

Khởi đầu dùng ứng dụng mặc định của Windows/Ubuntu/macOS qua native opener. Tránh làm trình đọc mọi định dạng ngay. Có thể thêm reader PDF trong app sau khi thư viện ổn định, có thumbnail, chọn trang và nhớ trang gần nhất; khi triển khai phải kiểm tra cùng hành vi trên cả ba nền tảng.

Phân biệt **lưu được file**, **mở đọc được trên máy**, **AI xử lý được**. Nếu máy không có trình xem thì giữ tài liệu, hiện lỗi rõ ràng và cho mở thư mục. Không tự chạy file thực thi/script. Nếu thêm preview Markdown/HTML, không chạy HTML/script từ tài liệu hoặc tải ảnh ngoài mà người dùng chưa chọn.

Với PDF scan hoặc ảnh: trạng thái **Cần OCR / cần model đọc ảnh**; không coi text trống là đã hiểu tài liệu. Cache text/thumbnail gắn với checksum và phiên bản bộ đọc, có thể xóa và tạo lại. File quá lớn được lưu bình thường nếu đủ dung lượng nhưng bị tách khỏi lượt gửi AI nếu vượt khả năng model; thư viện không bị giới hạn theo quota AI.

## 5. Bộ mẫu dùng với AI chat

Đặt nút **Tải bộ mẫu AI** cạnh **Nạp JSON** trong Ngân hàng. Gói tải về gồm [hướng dẫn](ai-chat/HUONG-DAN.md), [prompt mẫu](ai-chat/PROMPT.md) và [JSON mẫu](ai-chat/questions.example.json). Người dùng vẫn tải được bộ mẫu khi chưa có môn hoặc tài liệu trong app.

1. Mở AI chat đang dùng và đính kèm slide, bài tập, đề mẫu, đề đã thi hoặc tài liệu khác mà chat đọc được.
2. Điền môn, phạm vi, độ khó và số câu vào prompt. Dán hoặc đính kèm prompt và JSON mẫu. AI dùng tài liệu để sinh nội dung và dùng JSON mẫu để định dạng đầu ra.
3. Tải file JSON hoặc sao chép kết quả rồi lưu UTF-8. Quay lại **Ngân hàng → Nạp JSON → Kiểm tra JSON**. Duyệt câu hỏi, đáp án và lời giải với tài liệu nguồn trước khi tạo đề.

Từ Thư viện, thao tác **Chuẩn bị cho AI** có thể điền trước môn và chủ đề, sao chép prompt và mở vị trí tệp đã chọn. Nếu người dùng chỉ muốn gửi vài trang, dùng file đã cắt hoặc đoạn trích. Phạm vi người dùng ghi trong prompt chỉ hướng dẫn AI chọn nội dung, còn dữ liệu gửi phụ thuộc vào file họ đính kèm.

Quyền tải file và quota phụ thuộc gói chat của người dùng. Phí trong phương án API được cân nhắc trước đây sẽ thuộc dự án hoặc tổ chức gắn với khóa gọi. Luồng bộ mẫu thực hiện trong AI chat và không phát sinh lượt gọi API từ Exam Studio. [OpenAI](https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform), [Gemini](https://aistudio.google.com/docs/billing), [Claude](https://support.claude.com/en/articles/9876003-why-is-claude-api-usage-billed-separately-from-my-paid-claude-plan).

Mẫu đầu ra theo [chuẩn câu hỏi hiện có](QUESTION_FORMAT.md). Exam Studio kiểm tra cấu trúc và biểu thức trước khi nhập, còn người dùng kiểm tra tính đúng của nội dung. Xuất mẫu và nhập câu hỏi là thao tác riêng với bắt đầu lượt làm đề.

## 6. Tính nhất quán dữ liệu và sao lưu

Rust phụ trách file, checksum và đọc nội dung. Giao diện phụ trách chọn, lọc và xem trước. Dùng SQLite hiện có, không cần PostgreSQL hoặc vector database cho bản đầu. Trước mắt chọn file/phạm vi rõ ràng; tìm kiếm tên/ghi chú bằng SQLite, tìm toàn văn/OCR/RAG chỉ làm khi có nhu cầu thực tế.

Các bảng dự kiến, **chưa phải migration đã triển khai**:

| Nhóm | Vai trò |
| --- | --- |
| `library_roots` | Root mặc định/theo môn, trạng thái sẵn sàng |
| `document_assets` | File vật lý/đường dẫn liên kết, hash, MIME, size, version |
| `documents` | ID, môn, tên hiển thị, ghi chú, asset, thời gian, trạng thái thùng rác |
| `document_topics` | Gắn nhiều chủ đề hiện có trong cùng môn |

Các thực thể có ID riêng dùng `INTEGER PRIMARY KEY AUTOINCREMENT`; bảng liên kết dùng unique/composite key thích hợp. Không tạo lại bản sao môn/chủ đề và không tái đánh số sau xóa.

Không ghép nội dung file vào `AppData` rồi ghi lại toàn bộ workspace mỗi lần trả lời câu hỏi. Thêm command/transaction riêng cho thư viện; xem lại các lệnh xóa/gộp hiện có để không cascade mất tài liệu. Đồng bộ migration và sao lưu trước khi phát hành tính năng.

| Tình huống | Hành vi đề xuất |
| --- | --- |
| Đổi tên/gộp môn hoặc chủ đề | Cập nhật quan hệ, giữ ID tài liệu/file và nguồn câu hỏi; khi gộp giải quyết trùng tên bằng ánh xạ chủ đề, không chỉ so chuỗi |
| Xóa chủ đề | Bỏ gắn chủ đề đó, giữ tài liệu và những gắn kết khác; không xóa file |
| Xóa môn có tài liệu | Dialog hiện thêm số tài liệu/dung lượng; yêu cầu chuyển tài liệu sang môn khác hoặc đưa vào thùng rác cùng thao tác xóa, vẫn giữ xác nhận tên môn |
| Xóa tài liệu managed | Chuyển thùng rác logic; bản đầu chỉ xóa vĩnh viễn khi người dùng chọn, không tự dọn theo thời gian |
| Xóa liên kết | Bỏ khỏi thư viện/thùng rác logic; không xóa file bên ngoài |
| File thiếu/root offline | Báo trạng thái và cho chọn lại, không tạo root/kho rỗng thay thế âm thầm |

Thùng rác lưu nhãn môn/chủ đề gốc để không mất ngữ cảnh khi danh mục đã xóa. Khi khôi phục, chọn môn/chủ đề còn tồn tại; nếu cần tạo lại danh mục thì tạo qua Ngân hàng với ID mới, không dùng lại ID đã xóa. Xóa vĩnh viễn file managed phải kiểm tra không còn liên kết/phiên bản/draft cần file đó; giữ thông tin trích nguồn của câu hỏi dưới dạng snapshot nếu nguồn đã mất.

Nhập file dùng file tạm → checksum → hoàn tất file → transaction metadata. Nếu lỗi hoặc crash, có thể đối soát file mồ côi và retry, không hiện tài liệu “sẵn sàng” khi copy chưa hoàn thành. Khi root mất quyền đọc, không tự chuyển sang root mới làm người dùng tưởng tài liệu biến mất.

**Sao lưu:** bản sao lưu JSON hiện có chỉ bảo đảm dữ liệu được định nghĩa trong định dạng hiện hành; nó chưa sao lưu thư viện tương lai. Cần gói backup mới gồm manifest có version, database/snapshot và file managed kèm checksum. File liên kết ngoài chỉ được đưa vào gói nếu người dùng chọn; phần tổng kết phải liệt kê rõ file bị bỏ qua. Bỏ cache khỏi backup mặc định. Khôi phục phải chặn đường dẫn thoát thư mục đích, xử lý trùng và được thử trên máy khác trước phát hành.

## 7. Nghiệm thu các bước còn lại

- **Tải bộ mẫu trong Ngân hàng.** Mở được gói tải xuống khi offline, có đủ ba file. JSON mẫu đi qua bộ nhập hiện có. Hướng dẫn bao gồm cả đính kèm và dán nội dung.
- **Thư viện local.** Kiểm tra đường dẫn Unicode, file mất, gộp/xóa danh mục, sao lưu và khôi phục sang máy khác.
- **Chuẩn bị từ Thư viện.** Prompt điền đúng môn/chủ đề. Người dùng chọn rõ tệp định gửi và có thể quay lại nạp kết quả qua Ngân hàng.
