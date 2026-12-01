# Khuyến Học – Đọc PDF (PWA)

Web app đọc PDF chạy hoàn toàn trên trình duyệt, tối ưu cho iPhone (Safari).
Không server, không backend, không tốn phí. Toàn bộ là file tĩnh, đưa lên GitHub Pages là dùng được.

**Địa chỉ sau khi bật GitHub Pages:** https://tdat-universe.github.io/encourage-learning/

## Tính năng

- **Thư viện:** thêm PDF từ máy, xem ảnh bìa, % đã đọc, lần đọc gần nhất, xoá sách.
- **Đọc PDF** bằng PDF.js (lưu sẵn trong `lib/`, không dùng CDN):
  - Cuộn dọc liên tục hoặc lật từng trang bằng cách vuốt (trái = trang sau, phải = trang trước), có hiệu ứng lật sách 3D (tắt được trong nút Aa)
  - Chụm 2 ngón để zoom, nút − / ＋, chạm vào `100%` để trở về
  - Gõ số trang để nhảy tới, kéo thanh trượt tiến độ
  - Màu trang: tự động / sáng / tối (đảo màu trang PDF) / sepia
  - Tìm chữ trong sách, gõ không dấu cũng được (gõ "sach" vẫn ra "sách")
  - **Đọc dạng chữ** (nút Aa → Kiểu hiển thị): rút chữ khỏi PDF, dàn lại như sách điện tử; chỉnh cỡ chữ (nút − / ＋), kiểu chữ, giãn dòng – chữ to hơn thì số trang tự tăng. Không có ảnh/bảng; PDF scan hoặc dùng font cũ (VNI/TCVN3) không dùng được chế độ này.
  - Chỉ vẽ các trang gần màn hình, trang ở xa thì giải phóng canvas để tiết kiệm RAM
- **Tự lưu tiến độ** cho từng sách (trang, zoom, cách đọc, màu trang) ngay khi lật trang, kể cả khi kill app. Mở lại app là vào thẳng sách đang đọc dở, đúng trang cũ.
- **Thời gian đọc:** chỉ tính khi app đang hiện trên màn hình, không chạy nền và không có bộ đếm chạy liên tục.
  Màn hình thống kê có số phút hôm nay, 7 ngày, tổng cộng, chuỗi ngày đọc và thời gian theo từng sách.
- **Offline (không cần mạng):** service worker tải sẵn toàn bộ app, PDF.js cùng font chuẩn và bảng mã (~4 MB) ngay lần đầu mở; file PDF nằm trong IndexedDB. Tắt mạng hay bật chế độ máy bay vẫn mở app, đọc, tìm kiếm và lưu tiến độ bình thường. Khi mất mạng, thư viện hiện nhãn "Offline".
- **Sao lưu:** xuất/nhập tiến độ và thống kê ra file JSON.

## Cấu trúc thư mục

```
index.html        Giao diện (3 màn hình: thư viện, đọc, thống kê)
styles.css        Giao diện, dark mode, safe-area cho iPhone
app.js            Khởi động + điều hướng (#/, #/read/<id>, #/stats)
sw.js             Service worker (chạy offline)
manifest.json     Thông tin PWA
js/db.js          Lưu trữ IndexedDB (sách, file PDF, thời gian theo ngày)
js/timer.js       Đếm thời gian đọc (Page Visibility API)
js/pdf.js         Nạp PDF.js, mở PDF, tạo ảnh bìa
js/library.js     Màn hình thư viện
js/reader.js      Trình đọc (zoom, lật trang, tìm kiếm, render lười)
js/stats.js       Màn hình thống kê
js/backup.js      Xuất / nhập JSON
js/textview.js    Chế độ đọc dạng chữ (tách chữ thành đoạn, tự chia trang)
js/store.js       Kho sách (tải sách có sẵn về máy)
js/util.js        Hàm dùng chung
catalog/          Kho sách: catalog.json + file PDF (chỉ sách hết bản quyền)
lib/pdfjs/        PDF.js 4.10.38 (bản legacy, hợp với Safari đời cũ) + files.json (danh sách font/cmaps để tải sẵn)
icons/            Icon 192, 512, ios-icon-180 (icon Màn hình chính iPhone)
```

---

## Hướng dẫn đưa lên GitHub Pages (cho người mới)

Code đã có sẵn trong repo `Tdat-universe/encourage-learning`. Bạn chỉ cần **bật GitHub Pages**:

1. Mở https://github.com/Tdat-universe/encourage-learning và đăng nhập.
2. Bấm tab **Settings** (biểu tượng bánh răng, ở hàng tab phía trên).
3. Ở cột bên trái, chọn **Pages**.
4. Ở mục **Build and deployment**:
   - **Source:** chọn `Deploy from a branch`
   - **Branch:** chọn `main`, thư mục `/ (root)`, rồi bấm **Save**.
5. Đợi khoảng 1–2 phút rồi tải lại trang Settings → Pages. Khi thấy dòng
   *"Your site is live at https://tdat-universe.github.io/encourage-learning/"* là xong.

### Nếu sau này muốn tự làm từ đầu với repo khác

1. Tạo tài khoản ở https://github.com (miễn phí).
2. Bấm dấu **＋** ở góc trên bên phải → **New repository**, đặt tên (vd. `doc-pdf`), chọn **Public**, bấm **Create repository**.
3. Trong repo mới, bấm **uploading an existing file**, kéo **toàn bộ nội dung** thư mục này vào
   (gồm `index.html`, `app.js`, `sw.js`, `manifest.json`, `styles.css`, `.nojekyll` và các thư mục `js`, `lib`, `icons`).
   Kéo các file và thư mục nằm bên trong, không kéo cả thư mục mẹ.
4. Bấm **Commit changes**.
5. Bật Pages như các bước 2–5 ở trên. Địa chỉ sẽ có dạng `https://<tên-tài-khoản>.github.io/<tên-repo>/`.

### Cập nhật app sau khi sửa code

Mỗi khi sửa code, mở `sw.js` và **tăng số phiên bản**, ví dụ `const VERSION = 'v1';` → `'v2'`.
Nếu không tăng, iPhone sẽ tiếp tục chạy bản cũ đã lưu trong bộ đệm.
Sau khi đẩy code lên, có thể phải mở app 2 lần thì mới thấy bản mới.

---

## Cài lên iPhone

1. Mở **Safari** (bắt buộc dùng Safari; Chrome trên iPhone không cài PWA kiểu này được).
2. Vào địa chỉ `https://tdat-universe.github.io/encourage-learning/`.
3. Bấm nút **Chia sẻ** (ô vuông có mũi tên đi lên, ở thanh dưới cùng).
4. Kéo xuống, chọn **Thêm vào MH chính** (*Add to Home Screen*). Nếu không thấy, bấm **Sửa tác vụ** để bật lên.
5. Bấm **Thêm**. Icon **Khuyến Học** sẽ xuất hiện trên Màn hình chính.
6. **Luôn mở app từ icon này.** Dữ liệu (sách, tiến độ) của app trên Màn hình chính **tách biệt** với dữ liệu khi mở bằng tab Safari.
7. Mở app khi có mạng **một lần** và đợi tới khi hiện thông báo **"✓ Đã tải xong – giờ đọc được cả khi không có mạng"** (vài giây). Từ đó tắt mạng vẫn dùng được. Sách phải được **thêm vào app** thì mới đọc offline được (file chỉ nằm trên iCloud mà chưa tải về máy thì cần mạng lúc thêm).
8. Bấm **＋ Thêm PDF** để chọn sách từ ứng dụng **Tệp** (iCloud Drive, trên iPhone, Google Drive…).

---

## Giới hạn của iOS cần biết

- **Dữ liệu có thể bị xoá.** Safari có thể xoá dữ liệu của trang web (gồm cả sách đã thêm) nếu bạn
  **không mở app trong khoảng 7 ngày**. App đã được **thêm vào Màn hình chính** thì thường được miễn quy tắc này,
  và app có gọi `navigator.storage.persist()` để xin giữ lâu dài, nhưng Apple không cam kết chắc chắn.
  → Hãy **giữ file PDF gốc** trong ứng dụng Tệp/iCloud, và thỉnh thoảng bấm **Xuất dữ liệu** để sao lưu tiến độ.
- **Dung lượng:** iOS 17 trở lên cho mỗi trang web dùng khoảng tới ~60% dung lượng trống của máy; iOS cũ hơn ít hơn nhiều
  (khoảng 1 GB). Màn hình Thống kê có hiển thị dung lượng đã dùng. Khi máy gần đầy bộ nhớ, iOS có thể xoá dữ liệu web trước.
- **Xoá lịch sử Safari** (Cài đặt → Safari → Xoá lịch sử và dữ liệu) sẽ xoá luôn sách và tiến độ.
  **Xoá icon app** khỏi Màn hình chính cũng xoá dữ liệu của app.
- **Bộ nhớ canvas:** Safari giới hạn RAM dành cho canvas. App đã chỉ vẽ vài trang quanh vị trí đang đọc và giảm độ nét khi zoom rất lớn.
  PDF quá nặng (scan hàng trăm MB) vẫn có thể bị chậm hoặc tự tải lại.
- **Không chạy nền:** khi bạn tắt màn hình hoặc chuyển sang app khác, iOS dừng app ngay. App đã lưu thời gian đọc ở đúng lúc đó,
  nên không mất dữ liệu.
- **Thời gian đọc:** nếu bạn để màn hình sáng mà không chạm quá **10 phút**, phần thời gian sau đó không được tính
  (tránh trường hợp để máy trên bàn mà vẫn bị cộng giờ).
- **Xuất dữ liệu** trên iPhone sẽ mở bảng **Chia sẻ**. Chọn **Lưu vào Tệp** để giữ file JSON.
- **Nhập dữ liệu** khôi phục tiến độ và thống kê, nhưng **không khôi phục file PDF**. Sách nào chưa có file sẽ hiện "Thiếu file".
  Bấm **Thêm PDF** chọn đúng file đó (cùng tên, cùng dung lượng) là tiến độ cũ được gắn lại.

## Chạy thử trên máy tính

Cần một server tĩnh bất kỳ (service worker không chạy khi mở file trực tiếp bằng `file://`), ví dụ:

```
npx serve .
```

Sau đó mở địa chỉ mà lệnh in ra.

## Giấy phép bên thứ ba

PDF.js © Mozilla, giấy phép Apache 2.0 (xem `lib/pdfjs/LICENSE`).
