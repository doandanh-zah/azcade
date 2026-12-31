# AZCADE Web V2.4.0

Frontend React, TypeScript, Vite và Tailwind cho trang 10 Web · Prototype (round 3).

## Windows và VS Code

Giải nén vào thư mục mới. Mở chính thư mục vừa giải nén chứa package.json trong VS Code.
Mở Terminal → New Terminal. Đã thử với Node.js 24.

```powershell
npm.cmd ci
npm.cmd run dev
```

Mở địa chỉ Local mà Vite in ra, thường là http://127.0.0.1:8065/. Các lần sau chỉ chạy npm.cmd run dev. Dừng bằng Ctrl+C.
Nếu bản cũ đang chạy, dừng bản cũ trước để tránh mở nhầm website.

## Dùng thử

- Trang chủ / có hiệu ứng cuộn Build → Review → Play. Người bật giảm chuyển động sẽ thấy nội dung ngay.
- /listing/cinderstep-courier có 6 góc cắt từ ảnh minh họa, thông tin, đánh giá mẫu và game tương tự.
- /studio/sign-in cho chọn email, Google, GitHub hoặc Phantom. Bấm phương thức để đổi màu, sau đó chọn Enter Studio demo.
- /studio/games → Open editor để sửa thông tin, chọn icon, cover, ảnh gameplay và tệp APK, xem trước, gửi duyệt.
- /admin/sign-in dùng mã DEMO. Không nhập token thật. Chọn Staff console ở chân trang chủ.
- /admin/queue cho chọn game, kiểm tra phiên bản, gửi phản hồi hoặc duyệt. Trạng thái được lưu cục bộ ở cùng trình duyệt và cùng địa chỉ, cổng.
- /pages là mục lục của 18 màn hình và trang danh sách game. Mở trực tiếp được từng màn để thử UI.
- Đăng nhập, xét duyệt, ví, thống kê, thông tin build và kiểm tra tự động đều là mô phỏng. Ảnh tải vào được thu nhỏ, APK chỉ lưu tên. Chưa có xác thực hay phân quyền thật. Không sử dụng dữ liệu nhạy cảm.
- Studio và Admin sử dụng chung dữ liệu demo tại localStorage azcade-web-demo-v1. Dung lượng lưu ảnh phụ thuộc trình duyệt.

## Phát triển

- src/features/public, auth, editor, admin lần lượt chứa trang chi tiết và hiệu ứng, đăng nhập Studio, Game Editor, Admin.
- src/design/01.tsx là trang chủ desktop. Các file 04–09 được giữ để đối chiếu thiết kế cũ. Studio dùng src/features/StudioLayout.tsx, src/features/responsive/Studio.tsx và src/styles/studio.css. src/components chứa UI dùng lại. src/styles chứa Tailwind và CSS.
- src/services/api.ts là API client Axios và mock adapter. src/state/store.ts quản lý Zustand. src/types chứa hợp đồng dữ liệu. Cần thay các phương thức mô phỏng và thao tác store bằng API thật khi nhóm cung cấp backend. VITE_API_BASE_URL chỉ đặt địa chỉ client.
- npm.cmd run build kiểm tra kiểu và build vào dist. npm.cmd run lint hiện chạy tsc. npm.cmd run format dùng Prettier.
- npm.cmd test chạy Vitest. Chạy npx.cmd playwright install chromium rồi npm.cmd run test:e2e để kiểm tra giao diện.
- Khi đưa lên hosting cần fallback URL SPA về index.html.

## Đối chiếu

Dựa trên V1, ảnh trang 02, 03, 15–18 và ảnh hiệu ứng cuộn do người dùng cung cấp. Bản Figma mới chưa mở được do giới hạn lượt đọc và WebGL. Các màn Account và Editor Listing cần đối chiếu thêm. Trang chủ chuyển sang bố cục gọn dưới 1024 px. Studio và Editor dùng chung thanh bên trên 900 px, menu mở bằng nút ☰ ở 900 px trở xuống. Màn hình nhỏ dùng chung dữ liệu với giao diện desktop trong cùng trình duyệt. Mục công cụ và thống kê hiển thị bản tóm tắt. Không có ứng dụng mobile, backend hay database.

## Listing examples

Mở /listing từ thanh điều hướng hoặc tiêu đề Listing examples. Kéo hàng game bằng chuột, dùng thanh trượt bên dưới hoặc hai nút mũi tên. Chọn View all games để hiện cả sáu game cùng lúc. Bấm thẻ để xem chi tiết.

## Truy cập Admin

Trên máy tính mở /admin/sign-in hoặc chọn Staff console ở chân trang chủ.
Trên điện thoại mở menu ☰ → Staff console. Nhập DEMO vào Reviewer access token rồi nhấn Sign in.
Dùng địa chỉ website đã chia sẻ khi mở từ thiết bị khác. 127.0.0.1 chỉ trỏ tới chính thiết bị đang dùng.
Đây là bản mô phỏng công khai. Không nhập token thật. Dữ liệu chưa đồng bộ giữa các máy.

## Thay đổi trong 2.4.0

- Mở game theo mẫu /editor/listing/pixel-courier. Các bước khác dùng media, build, review và giữ ID. Link cũ thiếu ID chuyển đến game đã chọn gần nhất. ID lạ hiện thông báo.
- Khi chưa đăng nhập, Create game mở /studio/sign-in?next=create. Chỉ giá trị create được chấp nhận. Đăng nhập thường về Dashboard.
- APK mẫu và APK từ máy chỉ được chọn để xem trước. Bấm Create draft để xác nhận. Kiểm tra tệp trên trình duyệt chỉ dựa vào tên và dung lượng.
- Bộ kiểm tra submit ở src/features/editor/checks.ts giữ 3 yêu cầu của bản trước. Media được khuyến nghị, không chặn gửi. Mỗi liên kết lỗi mở đúng game và đặt con trỏ vào ô cần sửa.
- Cập nhật ảnh giới thiệu ở public/dashboard.png và public/editor.png bằng ảnh chụp từ dữ liệu demo. Các trang Studio thật vẫn là component React.

## Cần xác nhận trước khi công bố

Sao chép .env.example thành .env.local. Điền các biến VITE_DOCS_URL, VITE_CONTACT_URL, VITE_TERMS_URL, VITE_PRIVACY_URL và VITE_SOCIAL_URL trước khi build. Dùng https:// hoặc mailto: cho liên hệ. Các biến VITE_ là công khai. Khi chưa có URL, footer mở nội dung hướng dẫn hoặc thông báo chờ xác nhận ở src/features/public/Publishing.tsx.

Thời gian duyệt, lịch thanh toán, ngưỡng rút và văn bản pháp lý cần nhóm AZCADE duyệt. Mức phí và dịch vụ dựa trên nội dung thiết kế cũ. Số 121.000+ là thiết bị Seeker đã kích hoạt theo Solana Mobile, không đại diện cho người dùng AZCADE Lobby.
https://solanamobile.com/blog/skr-buy-and-burns-are-live
