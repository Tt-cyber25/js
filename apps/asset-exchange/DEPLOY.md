# Đưa TokenVN lên mạng và lên kho ứng dụng

## Cách 0: Link công khai tạm thời từ máy tính của bạn (miễn phí, 1 phút)

Nhấp đúp `C:\TokenVN\chia-se-link.bat`. Script sẽ:
1. Tải công cụ `cloudflared` (Cloudflare Quick Tunnel, không cần tài khoản).
2. **Đổi mật khẩu admin demo** thành mật khẩu ngẫu nhiên và in ra màn hình, vì link sẽ công khai.
3. Chạy app và in ra một đường link dạng `https://xxxx.trycloudflare.com`. Mở link này trên điện thoại ở bất kỳ đâu, kể cả khi dùng 4G.

Giới hạn: link chỉ sống khi máy tính bật và cửa sổ đang mở, mỗi lần chạy link lại đổi. Chỉ dùng để demo, vì các tài khoản nhà đầu tư demo vẫn dùng mật khẩu chung `Demo@12345` (tiền ảo).

## Cách 1: Máy chủ đám mây chạy 24/7 (dùng Docker)

App có sẵn `Dockerfile`, không cần cài thư viện ngoài. Dữ liệu (kể cả ảnh/video bài viết trong `/app/data/uploads`) được lưu trong `/app/data`, **bắt buộc gắn ổ đĩa lưu trữ (volume)** vào đường dẫn này để không mất dữ liệu khi khởi động lại.

Biến môi trường bắt buộc:

| Biến | Giá trị |
|---|---|
| `JWT_SECRET` | chuỗi ngẫu nhiên ≥ 32 ký tự |
| `BANK_WEBHOOK_SECRET` | khóa bí mật chung với ngân hàng, ≥ 32 ký tự |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | tài khoản quản trị đầu tiên (mật khẩu ≥ 12 ký tự) |
| `ESCROW_BANK_ID`, `ESCROW_ACCOUNT_NO`, `ESCROW_ACCOUNT_NAME` | tài khoản phong tỏa thật |
| `TVP_VALUE_VND`, `TVP_SHOP_BUY_PER_1000`, `TVP_SHOP_SELL_PER_1000`, `TVP_ASSET_BUY_PER_1000`, `TVP_REFERRAL_BONUS`, `TVP_WELCOME_BONUS`, `TVP_MAX_REDEEM_BPS` (tùy chọn) | quy tắc điểm thưởng TVP. Mặc định: 1 điểm = 1 đ; 10/5/2 điểm mỗi 1.000 đ; thưởng giới thiệu 20.000/10.000; tối đa 10% tiền hàng |
| `SHOP_FEE_BPS` (tùy chọn) | phí sàn trên tiền hàng của Chợ, đơn vị 1/10.000 (300 = 3%) |
| `ADMIN_REQUIRE_2FA` (tùy chọn) | `1` = quyền quản trị chỉ có hiệu lực sau khi đăng nhập bằng mã xác thực 2 lớp. **Mặc định bật ở production.** |
| `ADMIN_HOST` (khuyến nghị) | tên miền riêng cho trang quản trị, ví dụ `admin.tokenvn.vn`. Khi đặt, quản trị chỉ dùng được qua tên miền này và `/admin` trên tên miền chính trả về 404 |
| `ADMIN_IP_ALLOWLIST` (tùy chọn) | danh sách IP được vào quản trị, cách nhau bằng dấu phẩy (ví dụ IP tĩnh văn phòng). Cần `TRUST_PROXY=1` (Dockerfile đã đặt sẵn) |
| `MAX_VIDEO_MB` (tùy chọn) | dung lượng video tối đa mỗi tệp, mặc định 30 |
| `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL` (khuyến nghị) | máy chủ TURN cho live/gọi video. Thiếu TURN thì người dùng 4G/mạng công ty có thể không kết nối được. Có thể dùng dịch vụ TURN của Cloudflare, Twilio hoặc metered.ca; `TURN_URL` nhận nhiều địa chỉ cách nhau bằng dấu phẩy |

Ở chế độ production: **không có dữ liệu demo**, **tắt nút "Mô phỏng ngân hàng"**, server từ chối khởi động nếu thiếu khóa bí mật.

**Render.com:** New → Web Service → kết nối repo GitHub → Root Directory `apps/asset-exchange` → Runtime Docker → thêm Disk gắn vào `/app/data` → nhập các biến môi trường ở trên.

**VPS (Ubuntu):**
```bash
docker build -t tokenvn apps/asset-exchange
docker run -d --restart=always -p 3000:3000 -v tokenvn-data:/app/data \
  -e JWT_SECRET=... -e BANK_WEBHOOK_SECRET=... -e ADMIN_EMAIL=... -e ADMIN_PASSWORD=... tokenvn
```
Đặt Caddy hoặc Nginx phía trước để có HTTPS cho tên miền của bạn.

### Trang quản trị & xác thực 2 lớp
1. Mở `https://<tên-miền>/admin`, đăng nhập bằng `ADMIN_EMAIL` / `ADMIN_PASSWORD` (bỏ trống ô mã).
2. Làm theo hướng dẫn **Bật xác thực 2 lớp**: cài Google/Microsoft Authenticator, nhập khóa thiết lập, nhập mã 6 số. Từ đó mỗi lần vào `/admin` đều cần mã 6 số; phiên quản trị hết hạn sau 2 giờ hoặc khi đóng tab.
3. (Khuyến nghị) Tên miền riêng: Render → Settings → Custom Domains → thêm `admin.<tên-miền>` vào **cùng service**, rồi đặt `ADMIN_HOST=admin.<tên-miền>`.
4. Mất điện thoại: Render → Shell → `node src/admin-2fa-reset.js <email>`, rồi bật lại 2FA ngay.

> Gói Free (không có Disk) xóa dữ liệu mỗi lần deploy, kể cả khóa 2FA: sau mỗi lần deploy phải bật 2FA lại.

## Cách 2: Đóng gói app Android (CH Play)

App đã là PWA đạt chuẩn cài đặt: có manifest, biểu tượng 192/512 (kèm bản maskable) và service worker.
1. Hoàn thành Cách 1, có tên miền HTTPS cố định.
2. Vào https://www.pwabuilder.com, nhập tên miền, chọn **Android → Generate**. Công cụ trả về file `.aab` và `assetlinks.json`.
3. Đặt `assetlinks.json` tại `public/.well-known/assetlinks.json` rồi triển khai lại, để app không hiện thanh địa chỉ.
4. Tạo tài khoản Google Play Console (25 USD), tải `.aab` lên kênh **Internal testing** trước.

iPhone: PWABuilder hoặc Capacitor đều cần **máy Mac + Xcode** và tài khoản Apple Developer (99 USD/năm).

> Lưu ý kiểm duyệt: app tài chính và đầu tư thường phải do **pháp nhân được cấp phép** đứng tên nộp. Hãy đọc chính sách hiện hành của Google Play và Apple, và chuẩn bị hồ sơ công ty trước khi nộp chính thức.
