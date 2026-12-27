# Trần Bá Vương — Portfolio

Website giới thiệu bản thân, kinh nghiệm giảng dạy và các dự án học tập tương tác.

**Xem trực tiếp:** [vuongtranvt1331-design.github.io/TBV_Resume](https://vuongtranvt1331-design.github.io/TBV_Resume/)

## Chạy trên máy

Trang là website tĩnh; từ thư mục gốc của repository, chạy:

```sh
python -m http.server 8000 --directory dist
```

Mở `http://localhost:8000` trong trình duyệt.

- `dist/`: website, hình ảnh và các trò chơi tích hợp.
- `vendor/swarm-cursors/`: Git submodule trỏ đến mã nguồn hiệu ứng [swarm-cursors](https://github.com/DhvanilPatel/swarm-cursors) tại phiên bản được sử dụng. Để tải submodule sau khi clone, chạy `git submodule update --init --recursive`.

## Family

[Xem báo cáo mẫu dành cho phụ huynh](https://vuongtranvt1331-design.github.io/TBV_Resume/play/apps/family/). Mỗi lần mở, trang chọn một trong ba học viên hư cấu. Nút **Đổi học viên** chọn một hồ sơ khác. Chỉnh sửa ở buổi học mới nhất chỉ tồn tại trong bộ nhớ của trang.

Giao diện trong `dist/play/apps/family/` được chuyển từ [Family của SpaceApps](https://github.com/vuongtranvt1331-design/SpaceApps/tree/a7c252499c5ce0139a796f4b938ea2a0421019f7/apps/family). Khi đồng bộ phiên bản mới, giữ riêng dữ liệu mẫu và phần chỉnh sửa trên máy. Bản portfolio không tải hồ sơ thật hay kết nối tài khoản học viên.
