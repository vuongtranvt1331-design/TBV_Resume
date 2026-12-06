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
