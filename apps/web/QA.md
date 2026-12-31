# AZCADE 2.4.0 · Báo cáo kiểm tra

Bản đối chiếu là ZIP 2.3.1 do người dùng gửi, SHA-256 116e41bd8b1c65f42cc55217ba9c52095e90990bae2d2bbe624183537d6c335a.

## Lỗi đã tái hiện

Sáu bài kiểm tra đầu trong tests/e2e/regression.spec.ts đều thất bại trên 2.3.1. Chạy lại sau sửa trên bản build.

| Tình huống | Kết quả sau sửa |
|---|---|
| Mở Pixel Courier rồi Chill Night, Back hai lần, tải lại và Forward | Đúng tên game theo URL ở từng lần |
| Chọn mẫu hợp lệ rồi mẫu lỗi ngay trong cùng lượt xử lý | Không tạo draft, xóa lựa chọn, khóa nút xác nhận |
| Create game từ trang chủ | Đăng nhập tiếp tục đến Create game |
| Trang đăng nhập Studio | Không còn đoạn devnet và đường dẫn nhân viên |
| Pixel Courier chỉ thiếu APK | Chỉ báo APK, liên kết mở Build và focus ô tệp |
| Carousel desktop | 5 nút có tên, Enter thay đổi trạng thái aria-pressed |

## Kiểm tra bổ sung

- TypeScript và Vite production build. Playwright kiểm tra thao tác trong Chromium, bao gồm kích thước 320–2560 px cho phần căn ảnh. Vitest kiểm tra đủ 8 tổ hợp trường tên, mô tả, APK và 4 luồng dữ liệu mô phỏng.
- gstack 1.116.2.0 chạy browse trên bản cục bộ, kiểm tra Dashboard, cây trợ năng trang chủ, đổi slide, đích đăng nhập và Review của Pixel Courier. gstack-gate-diff rà các thay đổi kiểm thử so với bản gốc. Hai ảnh PNG được xem trực tiếp trong trình duyệt.
- Cập nhật đường vào Staff console trong các bài test. Khi menu điện thoại mở, có đường dẫn ở cả menu và chân trang. Bài test chọn đúng menu, giữ nguyên các bước duyệt và gửi phản hồi.
- Chưa kiểm tra Safari, điện thoại thật, dịch vụ xác thực, thiết bị Seeker hay thanh toán thật. Phân quyền và duyệt game chỉ là mô phỏng. Không dùng dữ liệu thật.
- Kết quả cuối cùng đạt 45/45 Playwright và 12/12 Vitest.
