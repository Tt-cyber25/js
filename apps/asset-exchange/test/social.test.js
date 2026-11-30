import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { openDb } from "../src/db.js";
import { createApp } from "../src/server.js";
import { detectContactInfo, stripJpeg, stripPng } from "../src/social.js";

const config = {
  isProd: false,
  jwtSecret: "test-jwt-secret-test-jwt-secret-1234",
  webhookSecret: "test-webhook-secret-test-webhook-1234",
  escrow: { bankId: "970422", accountNo: "123", accountName: "SPV TEST" },
  platformFeeBps: 500n,
  tradeFeeBps: 15n,
  sellTaxBps: 10n,
  bandBps: 1000n,
  tickSize: 10n,
  dividendTaxBps: 500n,
  orderTtlMinutes: 30,
  allowBankSimulator: true,
  maxVideoMb: 1,
};

describe("Bộ lọc thông tin liên hệ", () => {
  it("chặn SĐT, email, link, mạng xã hội, địa chỉ cụ thể kể cả khi lách", () => {
    const bad = [
      "gọi em 0901234567 nhé",
      "0 9 0 1 . 2 3 4 . 5 6 7",
      "o9o1 234 567",
      "không chín không một hai ba bốn năm sáu bảy",
      "+84 901 234 567",
      "STK 0011000000004 Vietcombank",
      "mail an.nguyen@gmail.com",
      "an nguyen a còng gmail chấm com",
      "add zalo mình",
      "z a l o: annguyen",
      "ｔｅｌｅｇｒａｍ",
      "t.me/annguyen",
      "WeChat id abc",
      "sđt em nè",
      "xem www.abc.vn",
      "Số 12 đường Lê Lợi",
      "ngõ 45 Láng Hạ",
      "địa chỉ: 25 Lê Lợi",
      "căn góc chung cư Sunrise City",
      "đất ở thôn 3 xã Tân Lập",
      "nhà mặt phố Huế, Hà Nội",
      "tổ dân phố 5",
      "liên hệ trực tiếp cho rẻ",
    ];
    for (const t of bad) assert.ok(detectContactInfo(t).length > 0, `phải chặn: ${t}`);
  });
  it("không chặn nội dung giới thiệu tài sản bình thường", () => {
    const good = [
      "Giá 1.000.000.000 đ, lợi suất 8%/năm",
      "Mua 2.000.000 và 1.000.000.000",
      "Khai trương ngày 12/11/2026 lúc 10:30",
      "DT 120m2, mặt tiền 8m",
      "Tài sản tốt. Có sổ đỏ chính chủ",
      "Hợp đồng của công ty. Có công chứng",
      "Ứng dụng trên điện thoại rất tiện",
      "Vị trí: Việt Trì, Phú Thọ",
      "Địa chỉ: xã Tân Lập, huyện Đan Phượng, Hà Nội",
      "Phường 12, Quận 3, TP. Hồ Chí Minh",
      "Lô đất mặt đường tỉnh lộ, gần Quốc lộ 2",
      "Đường đi vào rộng, xe tải vào được",
    ];
    for (const t of good) assert.deepEqual(detectContactInfo(t), [], `không được chặn: ${t}`);
  });
  it("xóa EXIF/GPS khỏi ảnh JPEG và metadata chữ khỏi PNG", () => {
    const seg = (m, body) => Buffer.concat([Buffer.from([0xff, m]), Buffer.from([0, body.length + 2]), body]);
    const jpeg = Buffer.concat([
      Buffer.from([0xff, 0xd8]),
      seg(0xe0, Buffer.from("JFIF\0\x01\x01\0\0\x01\0\x01\0\0", "latin1")),
      seg(0xe1, Buffer.from("Exif\0\0GPS 21.0285,105.8542", "latin1")),
      seg(0xfe, Buffer.from("comment 0901234567", "latin1")),
      Buffer.from([0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9]),
    ]);
    const out = stripJpeg(jpeg);
    assert.ok(!out.includes("GPS") && !out.includes("0901234567") && out.includes("JFIF"));
    const chunk = (type, data) => {
      const b = Buffer.alloc(12 + data.length);
      b.writeUInt32BE(data.length, 0);
      b.write(type, 4, "latin1");
      data.copy(b, 8);
      return b;
    };
    const png = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk("IHDR", Buffer.alloc(13)),
      chunk("tEXt", Buffer.from("Author\0Zalo 0901234567")),
      chunk("IDAT", Buffer.alloc(4)),
      chunk("IEND", Buffer.alloc(0)),
    ]);
    const p = stripPng(png);
    assert.ok(!p.includes("Zalo") && p.includes("IDAT") && p.includes("IEND"));
  });
});

describe("Cộng đồng qua HTTP API", () => {
  it("phân quyền đăng bài, tải ảnh/video, tin nhắn mở khóa sau khi mua token", async () => {
    const app = createApp({ config: { ...config, mediaDir: mkdtempSync(join(tmpdir(), "tvn-test-")) }, db: openDb(":memory:") });
    const server = createServer(app.handler).listen(0);
    const base = `http://127.0.0.1:${server.address().port}`;
    const call = async (path, { token, body, headers = {}, raw } = {}) => {
      const res = await fetch(base + path, {
        method: body !== undefined || raw !== undefined ? "POST" : "GET",
        headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }), ...headers },
        body: raw ?? (body && JSON.stringify(body)),
      });
      const ct = res.headers.get("content-type") || "";
      return { status: res.status, headers: res.headers, data: ct.includes("json") ? await res.json() : Buffer.from(await res.arrayBuffer()) };
    };
    try {
      const reg = async (email, role) => (await call("/api/auth/register", { body: { full_name: email.split("@")[0], email, password: "Password1!", role } })).data;
      const owner = await reg("owner@t.vn", "OWNER");
      const buyer = await reg("buyer@t.vn");
      const other = await reg("other@t.vn");
      app.db.run("UPDATE users SET kyc_status = 'VERIFIED'");
      const spv = app.ledger.createSpv(null, { company_name: "S", tax_code: "1", bank_custodian_name: "B" });
      const asset = app.ledger.submitAsset(owner.user.id, { asset_type: "ANTIQUE", title: "Bình gốm", valuation_amount: 100_000_000 });

      // Chưa được duyệt niêm yết: không được đăng bài / tải tệp
      assert.equal((await call("/api/posts", { token: owner.token, body: { asset_id: asset.id, body: "Giới thiệu" } })).status, 403);
      app.ledger.approveAsset(null, asset.id, { spv_id: spv });
      // Nhà đầu tư không có tài sản niêm yết: không được đăng, không được tải tệp (chặn trước khi nhận dữ liệu)
      assert.equal((await call("/api/posts", { token: buyer.token, body: { asset_id: asset.id, body: "Quảng cáo" } })).status, 403);
      assert.equal((await call("/api/media", { token: buyer.token, raw: Buffer.alloc(10), headers: { "Content-Type": "image/png" } })).status, 403);

      // Tải ảnh: định dạng giả mạo bị chặn
      assert.equal((await call("/api/media", { token: owner.token, raw: Buffer.from("<script>"), headers: { "Content-Type": "image/jpeg" } })).status, 415);
      const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0, 8, 69, 120, 105, 102, 0, 0, 0xff, 0xda, 0, 2, 1, 2, 3, 4, 5, 0xff, 0xd9]);
      const up = await call("/api/media", { token: owner.token, raw: jpeg, headers: { "Content-Type": "image/jpeg" } });
      assert.equal(up.status, 200);
      // Video vượt giới hạn
      const bigVideo = Buffer.alloc(1024 * 1024 + 10);
      bigVideo.write("ftyp", 4, "latin1");
      assert.equal((await call("/api/media", { token: owner.token, raw: bigVideo, headers: { "Content-Type": "video/mp4" } })).status, 413);
      // Chưa gắn vào bài viết: không công khai
      assert.equal((await call(`/api/media/${up.data.id}`)).status, 404);

      // Bài viết có SĐT bị chặn; bài sạch được đăng
      const badPost = await call("/api/posts", { token: owner.token, body: { asset_id: asset.id, body: "Liên hệ 0901 234 567 để mua rẻ hơn" } });
      assert.equal(badPost.status, 422);
      assert.equal(badPost.data.code, "CONTACT_INFO_BLOCKED");
      const post = await call("/api/posts", { token: owner.token, body: { asset_id: asset.id, body: "Bình gốm thời Lý, giám định 2025", media_ids: [up.data.id] } });
      assert.equal(post.status, 200);
      // Không gắn lại tệp đã dùng
      assert.equal((await call("/api/posts", { token: owner.token, body: { asset_id: asset.id, body: "x", media_ids: [up.data.id] } })).status, 400);
      const feed = (await call("/api/posts")).data;
      assert.equal(feed.length, 1);
      assert.equal(feed[0].author_badge, "Chủ tài sản");
      const img = await call(`/api/media/${up.data.id}`);
      assert.equal(img.status, 200);
      assert.equal(img.headers.get("content-type"), "image/jpeg");
      assert.ok(!img.data.includes("Exif"));
      const part = await call(`/api/media/${up.data.id}`, { headers: { Range: "bytes=0-1" } });
      assert.equal(part.status, 206);
      assert.equal(part.data.length, 2);

      // Tin nhắn riêng: người chưa mua không được gửi thông tin liên hệ
      const conv = (await call("/api/conversations", { token: buyer.token, body: { user_id: owner.user.id, asset_id: asset.id } })).data;
      assert.equal((await call(`/api/conversations/${conv.id}/messages`, { token: buyer.token, body: { body: "Cho em xin zalo" } })).status, 422);
      assert.equal((await call(`/api/conversations/${conv.id}/messages`, { token: owner.token, body: { body: "Gọi anh 0912 345 678" } })).status, 422);
      assert.equal((await call(`/api/conversations/${conv.id}/messages`, { token: buyer.token, body: { body: "Tài sản còn bao nhiêu token?" } })).status, 200);
      // Người ngoài không đọc được hội thoại
      assert.equal((await call(`/api/conversations/${conv.id}/messages`, { token: other.token })).status, 404);
      assert.equal((await call("/api/me", { token: owner.token })).data.chat_unread, "1");
      const msgs = (await call(`/api/conversations/${conv.id}/messages`, { token: owner.token })).data;
      assert.equal(msgs.conversation.contact_unlocked, false);
      assert.equal(msgs.messages.length, 1);
      assert.equal((await call("/api/me", { token: owner.token })).data.chat_unread, "0");

      // Phòng thảo luận chung: luôn chặn
      const room = (await call(`/api/assets/${asset.id}/room`, { token: other.token, body: {} })).data;
      assert.equal((await call(`/api/conversations/${room.id}/messages`, { token: other.token, body: { body: "ai cần thì ib riêng tele mình" } })).status, 422);
      assert.equal((await call(`/api/conversations/${room.id}/messages`, { token: buyer.token, body: { body: "Mọi người thấy tài sản này thế nào?" } })).status, 200);

      // Đơn mua đang chờ thanh toán: chưa mở khóa
      const o = app.ledger.createPrimaryOrder(buyer.user.id, asset.id, 10);
      assert.equal((await call(`/api/conversations/${conv.id}/messages`, { token: owner.token, body: { body: "SĐT anh 0912345678" } })).status, 422);
      // Hợp đồng mua token hoàn tất (ngân hàng xác nhận thanh toán) → được trao đổi liên hệ
      app.ledger.handleBankPayment({ reference_code: o.reference_code, amount: o.amount, bank_txn_id: "B1" });
      assert.equal((await call(`/api/conversations/${conv.id}/messages`, { token: owner.token, body: { body: "SĐT anh 0912345678" } })).status, 200);
      assert.equal((await call(`/api/conversations/${conv.id}/messages`, { token: buyer.token })).data.conversation.contact_unlocked, true);
      // Nhưng người chưa mua vẫn bị chặn khi nhắn chủ tài sản
      const conv2 = (await call("/api/conversations", { token: other.token, body: { user_id: owner.user.id } })).data;
      assert.equal((await call(`/api/conversations/${conv2.id}/messages`, { token: owner.token, body: { body: "SĐT anh 0912345678" } })).status, 422);

      // Cố tình vi phạm nhiều lần: khóa gửi
      for (let i = 0; i < 3; i++) await call(`/api/conversations/${conv2.id}/messages`, { token: other.token, body: { body: "zalo đi" } });
      const muted = await call(`/api/conversations/${conv2.id}/messages`, { token: other.token, body: { body: "zalo đi" } });
      assert.equal(muted.status, 422);
      const muted2 = await call(`/api/conversations/${conv2.id}/messages`, { token: other.token, body: { body: "chào bạn" } });
      assert.equal(muted2.status, 429);
      assert.equal(muted2.data.code, "CONTACT_MUTED");

      // Báo cáo vi phạm → admin thấy; admin ẩn bài → ảnh không còn công khai
      const adminU = app.ledger.registerUser({ full_name: "Ad", email: "ad@t.vn", password: "Password1!" });
      app.db.run("UPDATE users SET role = 'ADMIN' WHERE id = ?", adminU.id);
      const admin = (await call("/api/auth/login", { body: { email: "ad@t.vn", password: "Password1!" } })).data;
      assert.equal((await call("/api/reports", { token: buyer.token, body: { target_type: "POST", target_id: post.data.id, reason: "test" } })).status, 200);
      assert.equal((await call("/api/admin/reports", { token: buyer.token })).status, 403);
      const reports = (await call("/api/admin/reports", { token: admin.token })).data;
      assert.equal(reports.length, 1);
      assert.equal((await call(`/api/admin/posts/${post.data.id}/hide`, { token: admin.token, body: {} })).status, 200);
      assert.equal((await call("/api/posts")).data.length, 0);
      assert.equal((await call(`/api/media/${up.data.id}`)).status, 404);
      // Người khác không xóa được bài của chủ tài sản
      assert.equal((await call(`/api/posts/${post.data.id}/delete`, { token: buyer.token, body: {} })).status, 404);
    } finally {
      server.close();
    }
  });
});
