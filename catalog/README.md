# Kho sách

Sách trong thư mục này hiện ở mục **Kho sách** của app; người dùng bấm **Tải về** để lưu vào máy và đọc offline.

**Chỉ đặt ở đây sách hết bản quyền hoặc được phép chia sẻ tự do** – web này công khai, ai cũng tải được.
Lưu ý: tác phẩm gốc hết bản quyền nhưng **bản dịch** vẫn có thể còn bản quyền của người dịch.

## Thêm một cuốn

1. Chép file PDF vào thư mục này (mỗi file dưới 100 MB), ví dụ `truyen-kieu.pdf`.
2. (Không bắt buộc) chép ảnh bìa JPG/PNG, ví dụ `truyen-kieu.jpg`.
3. Thêm một mục vào `catalog.json`:

```json
{
  "books": [
    {
      "id": "truyen-kieu",
      "title": "Truyện Kiều",
      "author": "Nguyễn Du",
      "description": "Kiệt tác thơ lục bát, 3254 câu.",
      "file": "truyen-kieu.pdf",
      "cover": "truyen-kieu.jpg",
      "size": 1234567,
      "pages": 120,
      "license": "Phạm vi công cộng"
    }
  ]
}
```

- `id`: mã không dấu, không trùng, **không đổi về sau** (app dùng mã này để biết người dùng đã tải sách chưa).
- `size` (byte) và `pages` chỉ để hiển thị; `cover` bỏ trống thì app tự vẽ bìa chữ.
