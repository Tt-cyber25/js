# TokenVN – Sàn số hóa & giao dịch chia nhỏ tài sản thực

MVP web-app (PWA, ưu tiên điện thoại) để **số hóa, gọi vốn chia nhỏ và giao dịch liên tục như cổ phiếu/coin** 6 loại tài sản:

| Loại | Mã | Thu nhập chia cổ tức | Sự kiện tạm ngừng giao dịch |
|---|---|---|---|
| 🏠 Bất động sản | `VN-BDS-xxxx` | Tiền thuê (hỗ trợ Bán & thuê lại + quỹ dự phòng 6 tháng) | Thu hồi đất / quy hoạch |
| 📜 Bằng sáng chế | `VN-SC-xxxx` | Phí li-xăng | Tranh chấp / hủy hiệu lực văn bằng |
| ⚙️ Công nghệ | `VN-CN-xxxx` | Phí chuyển giao công nghệ | Tranh chấp quyền chuyển giao |
| ®️ Sản phẩm được bảo hộ SHTT | `VN-SHTT-xxxx` | Phí nhượng quyền | Tranh chấp / hủy văn bằng |
| 🎨 Tác phẩm sáng tạo | `VN-ST-xxxx` | Tiền bản quyền | Tranh chấp quyền tác giả |
| 🏺 Đồ cổ / cổ vật | `VN-DC-xxxx` | Phí trưng bày / cho thuê triển lãm | Nghi vấn nguồn gốc |

Mô hình theo bộ tài liệu đề án: **Công ty nền tảng (môi giới & công nghệ) → Công ty SPV đứng tên tài sản → Ngân hàng đối tác giữ tiền phong tỏa (Escrow) và lưu ký giấy tờ gốc**. Nền tảng không giữ tiền hộ và không đứng tên tài sản.

## Chạy thử

Yêu cầu **Node.js ≥ 22.13**. Không cần cài thư viện nào (dùng `node:sqlite`, `node:crypto`, `node:http` có sẵn).

```bash
cd apps/asset-exchange
cp .env.example .env      # tùy chọn
npm start                 # http://localhost:3000 — lần đầu tự tạo dữ liệu mẫu
npm test                  # 23 test: sổ cái, khớp lệnh, ví, bảo mật API
```

Tài khoản demo (mật khẩu `Demo@12345`): `admin@demo.vn`, `owner@demo.vn`, `owner2@demo.vn`, `investor@demo.vn`, `investor2@demo.vn`, `investor3@demo.vn`.

Ở môi trường dev, màn hình thanh toán có nút **"Mô phỏng ngân hàng báo có"**: server tự ký HMAC rồi đi đúng luồng webhook như ngân hàng thật. Khi `NODE_ENV=production` nút này và API của nó bị tắt.

## Sàn giao dịch (v2)

Được xây dựng từ phần nghiên cứu các app VNDirect, TCBS, SSI và Binance (xem [docs/NGHIEN_CUU_SAN_GIAO_DICH.md](docs/NGHIEN_CUU_SAN_GIAO_DICH.md)):

- **Bảng giá thời gian thực** (SSE): màu trần/sàn/tham chiếu, 3 bước giá mua/bán, nhấp nháy khi giá đổi, chế độ gọn hoặc đầy đủ, danh sách ★ theo dõi.
- **Màn hình giao dịch:**
  - biểu đồ nến 15m/1h/4h/1D kèm MA(7) và khối lượng;
  - sổ lệnh có thanh độ sâu, bấm vào giá để điền vào form;
  - lịch sử khớp lệnh;
  - form đặt lệnh **LO / MP / Dừng (stop-limit)**, nút 25–100%, xem trước phí và thuế;
  - các tab lệnh chờ, lịch sử lệnh, khớp của tôi, cảnh báo giá.
- **Bộ khớp lệnh liên tục** (`src/exchange.js`):
  - ưu tiên giá rồi thời gian, khớp tại giá của lệnh chờ;
  - biên độ ±10% quanh giá tham chiếu (giá đóng cửa ngày trước, theo giờ Việt Nam), bước giá 10đ;
  - phí 0,15% mỗi bên, thuế thu nhập cá nhân 0,1% khi bán;
  - chống tự khớp; lệnh MP chỉ khớp với lượng đang có trên sổ, phần còn lại tự hủy và hoàn tiền phong tỏa dư.
- **Ví tiền:** nạp bằng VietQR (webhook ghi có đúng số tiền thực nhận), rút về tài khoản chính chủ qua bảng kê chờ duyệt; mua sơ cấp được trả ngay bằng số dư ví.
- **Tài sản (NAV):** tiền khả dụng và phong tỏa, giá trị token, lãi/lỗ, giá vốn bình quân, cổ tức.
- Khi admin **tạm ngừng giao dịch** hoặc tất toán, mọi lệnh tự hủy và tiền/token phong tỏa được hoàn lại.
- Có test **bảo toàn tiền**: tổng tiền nạp luôn bằng số dư cộng phí và thuế.

> Nâng cấp từ bản cũ: cấu trúc cơ sở dữ liệu đã thay đổi. Hãy **xóa thư mục `data`** rồi chạy lại `npm start` để tạo dữ liệu mẫu mới, kèm 20 ngày lịch sử khớp lệnh.

## Tính năng

**Nhà đầu tư:** đăng ký, eKYC, xem thị trường theo loại tài sản, chi tiết tài sản (biểu đồ giá, báo cáo thu nhập P&L, hồ sơ pháp lý đã che, SPV và chứng thư lưu ký), mua sơ cấp bằng mã VietQR định danh, mua bán trên sàn khớp lệnh, biểu quyết, danh mục (tài sản ròng, lãi/lỗ, lịch sử cổ tức), giấy xác nhận sở hữu có dấu niêm phong SHA-256 (in hoặc lưu PDF), thông báo.

**Chủ tài sản:** gửi hồ sơ niêm yết với trường thông tin và bộ hồ sơ bắt buộc riêng cho từng loại tài sản; đề xuất chuộc lại tài sản (Call Option).

**Cộng đồng (mục 💬):**
- Chủ tài sản **đã được duyệt niêm yết** đăng bài giới thiệu kèm ảnh (JPEG/PNG ≤ 5 MB) và video (MP4/WebM, mặc định ≤ 30 MB). Ảnh được tự động xóa EXIF/GPS. Người chưa có tài sản niêm yết không đăng bài và không tải tệp được.
- Mỗi tài sản đã niêm yết có một **phòng thảo luận chung**. Người dùng còn có thể **nhắn tin riêng** cho chủ tài sản hoặc cho nhau.
- **Chặn thông tin liên hệ để giao dịch ngoài sàn:** số điện thoại, số tài khoản, email, đường link, địa chỉ cụ thể, Zalo/WeChat/Telegram/Facebook…, kể cả khi viết lách (chèn dấu cách, viết số bằng chữ, chữ "o" thay số 0, chữ full-width, "a còng… chấm com"). Bộ lọc áp dụng cho mọi bài viết, phòng thảo luận và tin nhắn riêng. Tin nhắn riêng chỉ được mở khóa khi một bên đã **hoàn tất hợp đồng mua token** tài sản của bên kia (mua sơ cấp đã được ngân hàng xác nhận, hoặc đã khớp lệnh mua trên sàn).
- Mỗi lần bị chặn được ghi vào nhật ký kiểm toán (`CONTACT_INFO_BLOCKED`, không lưu nội dung). Vi phạm 5 lần trong 1 giờ thì bị khóa gửi 1 giờ. Người dùng báo cáo vi phạm được, quản trị xử lý ở tab **Kiểm duyệt**.
- Giới hạn: bộ lọc không đọc chữ nằm trong ảnh/video và không xóa metadata video. Những trường hợp này dựa vào báo cáo và kiểm duyệt.

**Địa bàn & bộ lọc:**
- Vị trí tài sản chỉ công khai tới **xã/phường, quận/huyện, tỉnh/thành phố**. Hồ sơ niêm yết, bài viết và tin nhắn chứa số nhà, tên đường/phố/ngõ/hẻm, thôn/xóm/tổ dân phố hay tên tòa nhà/chung cư đều bị từ chối.
- Tọa độ (không bắt buộc) được làm tròn 0,01° (~1 km), chỉ dùng để lọc theo bán kính.
- Thị trường lọc được theo tỉnh, xã/phường (không phân biệt dấu), tầm giá token, tầm định giá, loại tài sản và **bán kính quanh vị trí người dùng (km)**. Vị trí người dùng chỉ dùng để tính khoảng cách, không lưu lại.

**Live, live đôi, họp chợ, gọi video nhóm (WebRTC):**
- **Phát live:** chủ tài sản đã niêm yết phát live giới thiệu tài sản. Người xem "Xin lên sóng", chủ phiên "Mời lên sóng" thì thành **live đôi** (tối đa 2 người phát, 20 người xem).
- **Họp chợ:** nhiều chủ tài sản cùng lên sóng giới thiệu (tối đa 6 người phát, 20 người xem).
- **Gọi video nhóm:** bấm "📹 Gọi video" trong tin nhắn riêng hoặc phòng thảo luận. Chỉ người trong cuộc trò chuyện vào được (tối đa 6 người lên hình).
- Bình luận trong phiên live luôn bị lọc thông tin liên hệ.
- Máy chủ chỉ làm tổng đài kết nối (SSE). Hình và tiếng đi thẳng giữa các thiết bị (mesh), nên số người bị giới hạn như trên. Muốn hàng trăm người xem cần thêm máy chủ media (SFU, ví dụ LiveKit).
- Giọng nói và hình ảnh trên sóng **không lọc tự động được**. Chủ phiên hoặc quản trị kết thúc phiên khi có vi phạm.

**Chợ hàng hóa & dịch vụ (mục 🛍️):**
- **Người bán phải là hộ kinh doanh hoặc doanh nghiệp** đã eKYC và được sàn xác minh. Sàn đối chiếu số đăng ký kinh doanh và mã số thuế, ghi nhận cửa hàng **tự xuất hóa đơn điện tử VAT**. Ai chưa có hộ kinh doanh gửi yêu cầu **dịch vụ đăng ký hộ kinh doanh**, quản trị xử lý.
- **Ngành hàng** (lọc theo ngành và nhóm):
  - **Thời trang:** quần áo, giày dép, mũ nón, túi xách, phụ kiện.
  - **Y tế · Dược · TPCN:** thuốc tây **không kê đơn**, đông y/dược liệu, TPCN, thiết bị y tế; **đặt khám bác sĩ** (tây y, đông y), **điều dưỡng / hộ sinh tại nhà** có đặt lịch. Cần giấy phép ngành và sàn duyệt từng sản phẩm. Luôn hiện nút **gọi cấp cứu 115**.
  - **Bảo hiểm:** do doanh nghiệp/đại lý có giấy phép cung cấp, chỉ **đăng ký tư vấn** qua tin nhắn trên sàn, không thanh toán trên sàn.
  - **Thực phẩm:** bắt buộc số Giấy chứng nhận ATTP hoặc bản tự công bố; có mã truy xuất nguồn gốc, xuất xứ, nhóm **đặc sản địa phương**.
  - **Giáo dục:** ôn thi các cấp, bồi dưỡng HSG, tin học, công nghệ, ngoại ngữ.
- **Bộ lọc:** ngành/nhóm, từ khóa, tỉnh, xã/phường, tầm giá, hộ kinh doanh/doanh nghiệp, có hóa đơn VAT, có chứng nhận, có truy xuất nguồn gốc, bán kính quanh người dùng.
- **Đơn hàng:** giỏ hàng gom theo người bán, thanh toán bằng ví. **Sàn tạm giữ tiền** và chỉ chuyển cho người bán (trừ phí `SHOP_FEE_BPS`, mặc định 3% tiền hàng) khi khách bấm "Đã nhận", hoặc sau 10 ngày nếu khách không khiếu nại. Có hủy đơn hoàn tiền, khiếu nại để quản trị xử lý, yêu cầu xuất hóa đơn VAT (người bán nhập số hóa đơn và mã tra cứu).
- **Vận chuyển:** trong nước (GHN, GHTK, Viettel Post, VNPost/EMS, J&T, Ninja Van, Ahamove, tự giao) và quốc tế (DHL, FedEx, UPS, EMS quốc tế). Người bán chọn đơn vị và nhập mã vận đơn. **Chưa kết nối API** của các hãng (tính phí, tạo vận đơn, tra hành trình tự động); cần hợp đồng và khóa API với từng hãng.
- Địa chỉ và điện thoại nhận hàng chỉ người bán của đơn đó và sàn được xem. Người mua đã thanh toán đơn được trao đổi liên hệ với người bán trong tin nhắn riêng.

**Điểm thưởng TVP:**
- Tích điểm khi mua hàng (10 điểm/1.000 đ), bán hàng (5 điểm/1.000 đ) trên Chợ, mua token sơ cấp (2 điểm/1.000 đ). Giới thiệu bạn bè bằng mã/link: người giới thiệu +20.000, người mới +10.000 khi người mới hoàn tất eKYC.
- Dùng điểm giảm tối đa 10% tiền hàng khi thanh toán trên Chợ (1 điểm = 1 đ). Sàn chịu phần giảm, người bán vẫn nhận đủ tiền. Hủy đơn thì hoàn lại điểm.
- **Không phải tiền:** không mua bằng tiền, không chuyển cho người khác, không đổi ra tiền mặt. Quản trị điều chỉnh điểm phải ghi lý do, có nhật ký. Các mức điểm cấu hình bằng biến `TVP_*`.
- Đồng coin TVN trên blockchain (bản chuẩn bị, chỉ testnet) nằm ở `apps/tvn-token`.

**Một app, hai chế độ:** người có gian hàng hoặc tài sản niêm yết bấm nút **🛒 Đang mua ⇄ 🏪 Đang bán** trên thanh trên cùng. Chế độ Bán có bảng điều khiển (đơn chờ giao, khiếu nại, doanh thu tháng, tiền sàn đang tạm giữ, tin nhắn chưa đọc, sắp hết hàng, sản phẩm bị từ chối, tài sản niêm yết) và thanh điều hướng riêng: Đơn bán, Sản phẩm, Niêm yết, Live, Tin nhắn.

**Trang quản trị tách riêng** tại `/admin` (hoặc tên miền riêng `ADMIN_HOST`), phiên đăng nhập riêng (hết khi đóng tab, tối đa 2 giờ), **bắt buộc xác thực 2 lớp TOTP** (Google/Microsoft Authenticator) ở production, có thể giới hạn IP (`ADMIN_IP_ALLOWLIST`). Tài khoản quản trị chưa qua đủ điều kiện chỉ được dùng như người dùng thường, mọi quyền quản trị đều bị khóa ở máy chủ. Đăng nhập sai mã, bật 2FA đều ghi nhật ký kiểm toán.

**Quản trị:** duyệt eKYC, thẩm định và gán SPV, kết thúc gọi vốn (đạt Soft Cap thì mở khóa token và giải ngân cho chủ tài sản; không đạt thì hoàn 100%), chia cổ tức (xem trước, lấy từ quỹ dự phòng), tạm ngừng hoặc mở lại giao dịch, tất toán theo ma trận thoái vốn, thực hiện chuộc lại, bảng kê chi xuất CSV để duyệt thủ công trên app ngân hàng, xem nhật ký kiểm toán và kiểm tra chuỗi băm.

## Quy tắc nghiệp vụ đã cài đặt

- **Tiền và token** chỉ dùng số nguyên (SQLite INTEGER, đọc ra dạng `BigInt`); tỷ lệ dùng basis points. Không có số thực.
- **Mua sơ cấp:** khi tạo đơn, token được giữ chỗ (`reserved_tokens`) nên không thể bán vượt; đơn hết hạn sau 30 phút. Token nhận được ở trạng thái khóa cho tới khi tài sản sang tên SPV.
- **Webhook ngân hàng** `POST /api/webhooks/bank-payment`: kiểm tra HMAC-SHA256 trên body gốc (header `x-signature`). Webhook gửi lại nhiều lần chỉ được xử lý một lần. Sai số tiền thì giữ đơn để xử lý thủ công. Tiền về muộn cho đơn đã hủy thì tự lập lệnh hoàn tiền.
- **Chia cổ tức:** trừ phí sàn 5%; trích thưởng 5–10% trên phần doanh thu vượt mức cơ sở cho người có đề xuất nâng giá trị đã được thông qua. Phần còn lại chia theo tỷ lệ token, làm tròn xuống, trừ thuế TNCN 5%. Mỗi kỳ chỉ chia một lần.
- **Biểu quyết:** thông qua khi số token đồng ý **vượt 75% tổng token phát hành**. Đề xuất bị bác bỏ ngay khi phần phản đối khiến nó không thể vượt ngưỡng. Token đã dùng để biểu quyết không được rao bán cho tới khi kết thúc biểu quyết (chống dùng một token bỏ phiếu hai lần).
- **Ma trận thoái vốn:**
  - Chủ cũ nắm trên 90% (Drag-Along): bán lãi thì chia theo tỷ lệ; bán lỗ thì cổ đông nhỏ được ưu tiên nhận đủ mệnh giá gốc, chủ cũ chịu phần lỗ.
  - Cổ đông phân tán: bắt buộc có đề xuất bán toàn bộ đã được thông qua trên 75%, sau đó chia theo tỷ lệ.
- **Tạm ngừng khẩn cấp:** hủy mọi lệnh bán và đơn đang chờ, trả token về người bán, gửi thông báo mức CRITICAL cho toàn bộ cổ đông.
- **Không tự chuyển tiền:** mọi khoản chi (cổ tức, rút tiền từ ví, hoàn tiền, giải ngân, tất toán) chỉ tạo **bảng kê chi** để admin duyệt thủ công trên app ngân hàng. CSV đã chống chèn công thức Excel.

## Bảo mật

- JWT HS256 (từ chối `alg: none`), mật khẩu băm bằng scrypt, giới hạn số lần đăng nhập. Vai trò luôn đọc lại từ DB; **không tin `user_id` gửi từ client** (đã có test chống IDOR). Người dùng không thể tự đăng ký làm ADMIN.
- Mọi thao tác thay đổi số dư chạy trong `BEGIN IMMEDIATE` (khóa ghi toàn DB, tuần tự hóa tương đương `SELECT … FOR UPDATE`). Có ràng buộc `CHECK` để số dư không thể âm.
- Nhật ký kiểm toán **chỉ thêm, không sửa được**: trigger chặn UPDATE/DELETE, các dòng nối với nhau bằng chuỗi băm SHA-256.
- Có CSP nghiêm ngặt (không inline script), escape toàn bộ dữ liệu khi hiển thị, giới hạn kích thước body, chống path traversal khi phục vụ file tĩnh. CCCD và số tài khoản được che khi trả về.
- Khóa bí mật chỉ nằm trong `.env`. Ở production, server không khởi động nếu thiếu `JWT_SECRET` hoặc `BANK_WEBHOOK_SECRET` (tối thiểu 32 ký tự).

## Cấu trúc

```
src/config.js      cấu hình, đọc .env
src/assetTypes.js  danh mục 6 loại tài sản (trường, hồ sơ bắt buộc, nhãn)
src/db.js          schema SQLite, transaction, audit hash-chain
src/auth.js        scrypt, JWT, HMAC
src/ledger.js      LÕI SỔ CÁI: gọi vốn, webhook, cổ tức, biểu quyết, thoái vốn, tạm ngừng
src/exchange.js    SÀN: ví tiền, khớp lệnh, biên độ, lệnh dừng, cảnh báo giá, nến, sổ lệnh
src/social.js      CỘNG ĐỒNG: bài viết, ảnh/video, phòng thảo luận, tin nhắn, bộ lọc thông tin liên hệ
src/geo.js        địa bàn hành chính (34 tỉnh/thành), tọa độ làm tròn, khoảng cách
src/live.js       live, live đôi, họp chợ, gọi video nhóm: tổng đài WebRTC
src/shop.js       CHỢ: người bán, ngành hàng có điều kiện, giỏ hàng, tạm giữ tiền, vận chuyển, hóa đơn
src/loyalty.js    ĐIỂM THƯỞNG TVP: tích điểm, giới thiệu, đổi điểm giảm giá
src/server.js      HTTP API + phục vụ PWA
src/seed.js        dữ liệu mẫu
public/            giao diện (HTML/CSS/JS thuần)
test/              node:test
```

## Trước khi vận hành thật (chưa có trong MVP)

- Kết nối eKYC thật (VNPT/FPT…), chữ ký số từ xa cho hợp đồng, Open API và Virtual Account của ngân hàng (thay cho nút mô phỏng), lưu trữ tệp hồ sơ.
- Chuyển sang PostgreSQL (Supabase) với Row Level Security nếu cần mở rộng nhiều máy chủ; tầng `db.js` đã tách riêng để dễ thay.
- Luật sư rà soát mô hình theo Luật Kinh doanh BĐS 2023, Luật Đất đai 2024, Luật Công nghiệp công nghệ số 2025 và Nghị quyết 05/2025/NQ-CP; với cổ vật cần thêm Luật Di sản văn hóa (bảo vật quốc gia không được mua bán), với sáng chế/nhãn hiệu cần Luật SHTT và đăng ký chuyển nhượng tại Cục SHTT. Kiểm thử xâm nhập (pentest) trước khi chạy tiền thật.
