## Mô tả thay đổi
<!-- Tóm tắt ngắn gọn tính năng / bản sửa lỗi -->

## Luồng nhánh (Bắt buộc)
- [ ] Nhánh làm việc đặt tên đúng chuẩn (`feature/*`, `fix/*`, `chore/*`, `docs/*`, `refactor/*`) và tạo PR vào **`dev`**
- [ ] Nếu đây là PR vào **`main`**: PR xuất phát từ nhánh **`dev`** và toàn bộ CI trên `dev` đã xanh

## Kiểm tra trước khi merge
- [ ] `npm run build` pass không lỗi TypeScript
- [ ] Các unit test liên quan pass
- [ ] (Nếu phát hành vào `main`) Đã cập nhật `CHANGELOG.md` và đồng bộ phiên bản (`MAJOR.[0..9].[0..9]`)
