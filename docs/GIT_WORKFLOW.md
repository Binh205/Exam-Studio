# Quy trình Git & Bảo vệ nhánh (`feature/* → dev → main`)

Repo **Exam Studio** áp dụng luồng nhánh chuẩn 2 tầng kết hợp CI/CD tự động trên GitHub Actions:

```text
feature/<ten-tinh-nang>  ──(PR + CI xanh)──▶  dev  ──(PR + CI xanh)──▶  main  ──(Tag vX.Y.Z)──▶  GitHub Release
```

## 1. Quy trình phát triển hàng ngày

### Bước 1: Tạo nhánh mới từ `dev`
```powershell
git checkout dev
git pull origin dev
git checkout -b feature/ten-tinh-nang
```
Các tiền tố nhánh hợp lệ khi PR vào `dev`: `feature/*`, `fix/*`, `bugfix/*`, `hotfix/*`, `chore/*`, `docs/*`, `refactor/*`, `test/*`.

### Bước 2: Code, commit và đẩy nhánh lên GitHub
```powershell
git add <files>
git commit -m "feat: mô tả thay đổi"
git push -u origin feature/ten-tinh-nang
```

### Bước 3: Mở Pull Request vào `dev`
- Tạo PR từ `feature/ten-tinh-nang` → **`dev`**.
- GitHub Actions (`CI & Branch Policy`) sẽ tự chạy 3 kiểm tra bắt buộc:
  1. `Branch Policy` (kiểm tra tên nhánh hợp lệ)
  2. `Build & Unit Tests` (`npm run build` + unit tests Node 24)
  3. `Rust Check & Tests` (`cargo test --locked`)
- Khi cả 3 check xanh → Merge vào `dev`.

### Bước 4: Đưa lên `main` & Phát hành
- Tạo PR từ **`dev` → `main`**.
- `Branch Policy` **chặn mọi PR vào `main` nếu không xuất phát từ `dev`**.
- Sau khi merge vào `main`, chuyển về `main`, pull mới nhất và chạy `npm run release` để tự động đồng bộ version, đóng gói Windows ký số và đẩy tag `vX.Y.Z` (kích hoạt `Release CD (Windows)`).

---

## 2. Bật khóa cứng nhánh trên GitHub Settings (chỉ làm 1 lần)

Vào **GitHub Repo → Settings → Rules → Rulesets → New ruleset → New branch ruleset**:

### Ruleset 1: Protect `main`
- **Ruleset Name**: `Protect main` · **Enforcement status**: `Active`
- **Target branches**: Include `main` (hoặc Default branch)
- Bật các mục sau:
  - [x] **Restrict deletions** (không cho xóa nhánh)
  - [x] **Block force pushes** (không cho `push --force`)
  - [x] **Require a pull request before merging** (chặn push thẳng vào `main`)
  - [x] **Require status checks to pass** → thêm 3 check:
    - `Branch Policy`
    - `Build & Unit Tests`
    - `Rust Check & Tests`

### Ruleset 2: Protect `dev`
- **Ruleset Name**: `Protect dev` · **Enforcement status**: `Active`
- **Target branches**: Include `dev`
- Bật các mục sau:
  - [x] **Restrict deletions**
  - [x] **Block force pushes**
  - [x] **Require a pull request before merging**
  - [x] **Require status checks to pass** → thêm 3 check:
    - `Branch Policy`
    - `Build & Unit Tests`
    - `Rust Check & Tests`

> **Mẹo để ký số tự động trên GitHub Actions CD (tùy chọn):** Nếu muốn `release-cd.yml` tự ký số file `.exe.sig` trên cloud, thêm 2 secret trong **Settings → Secrets and variables → Actions**: `TAURI_SIGNING_PRIVATE_KEY` và `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.
