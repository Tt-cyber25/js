import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { openDb } from "../src/db.js";
import { createApp } from "../src/server.js";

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
  shopFeeBps: 300,
};

describe("Chợ hàng hóa & dịch vụ", () => {
  it("xác minh người bán, ngành có điều kiện, tạm giữ tiền, giao hàng, khiếu nại, mở khóa liên hệ", async () => {
    const app = createApp({ config: { ...config, mediaDir: mkdtempSync(join(tmpdir(), "tvn-shop-")) }, db: openDb(":memory:") });
    const server = createServer(app.handler).listen(0);
    const base = `http://127.0.0.1:${server.address().port}`;
    const call = async (path, { token, body } = {}) => {
      const res = await fetch(base + path, {
        method: body !== undefined ? "POST" : "GET",
        headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
        body: body && JSON.stringify(body),
      });
      return { status: res.status, data: await res.json() };
    };
    try {
      const reg = async (email) => (await call("/api/auth/register", { body: { full_name: email.split("@")[0], email, password: "Password1!" } })).data;
      const seller = await reg("seller@t.vn");
      const buyer = await reg("buyer@t.vn");
      const other = await reg("other@t.vn");
      const adminU = app.ledger.registerUser({ full_name: "Ad", email: "ad@t.vn", password: "Password1!" });
      app.db.run("UPDATE users SET role = 'ADMIN', kyc_status = 'VERIFIED' WHERE id = ?", adminU.id);
      const admin = (await call("/api/auth/login", { body: { email: "ad@t.vn", password: "Password1!" } })).data;
      const shopInfo = {
        kind: "HOUSEHOLD", business_name: "Hộ KD Chè Phú Thọ", registration_no: "25A8-000123", tax_code: "0109999101",
        province: "Phú Thọ", ward: "Phường Việt Trì", lat: 21.32, lng: 105.4, ship_fee_domestic: 30000,
      };
      // Chưa eKYC: không đăng ký bán được
      assert.equal((await call("/api/shop/merchant", { token: seller.token, body: shopInfo })).status, 403);
      app.db.run("UPDATE users SET kyc_status = 'VERIFIED'");
      // Tên gian hàng chứa SĐT bị chặn
      assert.equal((await call("/api/shop/merchant", { token: seller.token, body: { ...shopInfo, business_name: "Chè ngon – 0901234567" } })).status, 422);
      const m = (await call("/api/shop/merchant", { token: seller.token, body: shopInfo })).data;
      const tea = { category: "FOOD", subcategory: "DAC_SAN", title: "Chè Long Cốc 500g", price: 180000, stock: 10, unit: "hộp", cert_no: "ATTP-PT-1", trace_code: "VN-PT-1", origin: "Phú Thọ" };
      // Chưa được xác minh: không đăng sản phẩm
      assert.equal((await call("/api/shop/products", { token: seller.token, body: tea })).status, 403);
      await call(`/api/admin/shop/merchants/${m.id}`, { token: admin.token, body: { approve: true } });
      // Thực phẩm thiếu chứng nhận ATTP
      assert.equal((await call("/api/shop/products", { token: seller.token, body: { ...tea, cert_no: "" } })).status, 400);
      // Ngành dược / khám bệnh cần giấy phép
      assert.equal((await call("/api/shop/products", { token: seller.token, body: { category: "HEALTH", subcategory: "KHAM_BENH", title: "Khám", price: 100000 } })).data.code, "LICENSE_REQUIRED");
      const p = (await call("/api/shop/products", { token: seller.token, body: tea })).data;
      assert.equal(p.status, "ACTIVE");
      const tpcn = (await call("/api/shop/products", { token: seller.token, body: { category: "HEALTH", subcategory: "TPCN", title: "Vitamin", price: 200000, stock: 5, cert_no: "123/ĐKSP" } })).data;
      assert.equal(tpcn.status, "PENDING"); // ngành có điều kiện chờ sàn duyệt

      // Bộ lọc
      const list = async (q) => (await call(`/api/shop/products?${new URLSearchParams(q)}`)).data.map((x) => x.title);
      assert.deepEqual(await list({ category: "FOOD" }), ["Chè Long Cốc 500g"]);
      assert.deepEqual(await list({ category: "HEALTH" }), []);
      assert.deepEqual(await list({ cert: "1", trace: "1", province: "phu tho" }), ["Chè Long Cốc 500g"]);
      assert.deepEqual(await list({ price_max: "100000" }), []);
      assert.deepEqual(await list({ lat: "21.03", lng: "105.85", radius_km: "20" }), []);
      assert.deepEqual(await list({ lat: "21.03", lng: "105.85", radius_km: "100" }), ["Chè Long Cốc 500g"]);

      // Ví không đủ tiền → không tạo đơn, không trừ kho
      const order = { items: [{ product_id: p.id, qty: 2 }], ship_method: "DOMESTIC", recipient: { name: "Người mua", phone: "0912345678", address: "Số 1 ngõ 2, Hà Nội" } };
      assert.equal((await call("/api/shop/checkout", { token: buyer.token, body: order })).data.code, "INSUFFICIENT_CASH");
      app.ledger.exchange.creditCash(buyer.user.id, 1_000_000n);
      const co = (await call("/api/shop/checkout", { token: buyer.token, body: order })).data;
      assert.equal(co.total, "390000"); // 2 × 180.000 + 30.000 phí ship
      assert.equal(app.ledger.exchange.cash(buyer.user.id).available, 610000n);
      assert.equal((await call(`/api/shop/products/${p.id}`)).data.stock, "8");
      // Địa chỉ người nhận: người bán thấy, người khác không
      const sOrders = (await call("/api/shop/orders?as=merchant", { token: seller.token })).data;
      assert.equal(sOrders[0].recipient.phone, "0912345678");
      assert.equal((await call(`/api/shop/orders/${co.orders[0].id}/ship`, { token: other.token, body: {} })).status, 404);

      // Sau khi đơn đã thanh toán: người mua & người bán được trao đổi liên hệ trong tin nhắn riêng; người khác thì không
      const conv = (await call("/api/conversations", { token: buyer.token, body: { user_id: seller.user.id } })).data;
      assert.equal((await call(`/api/conversations/${conv.id}/messages`, { token: seller.token, body: { body: "Shipper sẽ gọi số 0901234567" } })).status, 200);
      const conv2 = (await call("/api/conversations", { token: other.token, body: { user_id: seller.user.id } })).data;
      assert.equal((await call(`/api/conversations/${conv2.id}/messages`, { token: seller.token, body: { body: "Gọi tôi 0901234567" } })).status, 422);

      // Giao hàng → khách xác nhận → tiền về ví người bán (trừ 3% phí trên tiền hàng)
      assert.equal((await call(`/api/shop/orders/${co.orders[0].id}/ship`, { token: seller.token, body: { carrier: "GHN", tracking_no: "GHN123" } })).status, 200);
      assert.equal((await call(`/api/shop/orders/${co.orders[0].id}/invoice`, { token: seller.token, body: { invoice_no: "00000123" } })).status, 200);
      assert.equal((await call(`/api/shop/orders/${co.orders[0].id}/confirm`, { token: buyer.token, body: {} })).status, 200);
      assert.equal(app.ledger.exchange.cash(seller.user.id).available, 390000n - 10800n);

      // Hủy đơn chưa giao → hoàn tiền + trả kho
      const co2 = (await call("/api/shop/checkout", { token: buyer.token, body: { ...order, items: [{ product_id: p.id, qty: 1 }] } })).data;
      assert.equal((await call(`/api/shop/orders/${co2.orders[0].id}/cancel`, { token: buyer.token, body: {} })).status, 200);
      assert.equal(app.ledger.exchange.cash(buyer.user.id).available, 610000n);
      assert.equal((await call(`/api/shop/products/${p.id}`)).data.stock, "8");

      // Khiếu nại → sàn quyết định hoàn tiền
      const co3 = (await call("/api/shop/checkout", { token: buyer.token, body: { ...order, items: [{ product_id: p.id, qty: 1 }] } })).data;
      await call(`/api/shop/orders/${co3.orders[0].id}/ship`, { token: seller.token, body: { carrier: "GHTK", tracking_no: "T1" } });
      assert.equal((await call(`/api/shop/orders/${co3.orders[0].id}/dispute`, { token: buyer.token, body: { reason: "Hàng hỏng" } })).status, 200);
      assert.equal((await call(`/api/admin/shop/orders/${co3.orders[0].id}/resolve`, { token: buyer.token, body: { refund: true } })).status, 403);
      assert.equal((await call(`/api/admin/shop/orders/${co3.orders[0].id}/resolve`, { token: admin.token, body: { refund: true } })).status, 200);
      assert.equal(app.ledger.exchange.cash(buyer.user.id).available, 610000n);

      // Bảo hiểm: chỉ đăng ký tư vấn qua tin nhắn, không mua trực tiếp
      app.db.run("UPDATE merchants SET licenses_json = ? WHERE id = ?", JSON.stringify([{ kind: "INSURANCE", number: "DL-1" }]), m.id);
      const ins = (await call("/api/shop/products", { token: seller.token, body: { category: "INSURANCE", subcategory: "SUC_KHOE", title: "BH sức khỏe", price: 0 } })).data;
      await call(`/api/admin/shop/products/${ins.id}`, { token: admin.token, body: { approve: true } });
      assert.equal((await call("/api/shop/checkout", { token: other.token, body: { items: [{ product_id: ins.id, qty: 1 }] } })).status, 400);
      const lead = (await call(`/api/shop/products/${ins.id}/consult`, { token: other.token, body: {} })).data;
      assert.equal((await call(`/api/conversations/${lead.id}/messages`, { token: seller.token })).data.messages.length, 1);

      // Dịch vụ đăng ký hộ kinh doanh
      assert.equal((await call("/api/shop/hkd-requests", { token: other.token, body: { owner_name: "A", business_name: "Hộ KD A", business_line: "Bán lẻ quần áo", province: "Hà Nội", ward: "Phường Cầu Giấy" } })).status, 200);
      assert.equal((await call("/api/admin/shop", { token: admin.token })).data.hkd_requests.length, 1);
    } finally {
      server.close();
    }
  });
});
