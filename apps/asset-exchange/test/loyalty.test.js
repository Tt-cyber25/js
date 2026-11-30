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

describe("Điểm thưởng TVP", () => {
  it("giới thiệu, tích điểm khi đơn hoàn tất, đổi điểm tối đa 10%, hoàn điểm khi hủy", async () => {
    const app = createApp({ config: { ...config, mediaDir: mkdtempSync(join(tmpdir(), "tvn-loy-")) }, db: openDb(":memory:") });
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
      const L = app.ledger;
      const reg = async (email, ref_code) => (await call("/api/auth/register", { body: { full_name: email, email, password: "Password1!", ref_code } })).data;
      const adminU = L.registerUser({ full_name: "Ad", email: "ad@t.vn", password: "Password1!" });
      app.db.run("UPDATE users SET role = 'ADMIN', kyc_status = 'VERIFIED' WHERE id = ?", adminU.id);
      const seller = await reg("seller@t.vn");
      const code = (await call("/api/loyalty", { token: seller.token })).data.ref_code;
      assert.match(code, /^TVN[0-9A-F]{8}$/);
      const buyer = await reg("buyer@t.vn", code);
      // Thưởng giới thiệu chỉ khi người được giới thiệu hoàn tất eKYC
      assert.equal((await call("/api/loyalty", { token: seller.token })).data.balance, "0");
      for (const u of [seller, buyer]) {
        L.submitKyc(u.user.id, { cccd_number: "001090000001", bank_account_number: "1", bank_name: "B" });
        L.reviewKyc(adminU.id, u.user.id, true);
      }
      assert.equal((await call("/api/loyalty", { token: seller.token })).data.balance, "20000");
      assert.equal((await call("/api/loyalty", { token: buyer.token })).data.balance, "10000");

      // Người bán + sản phẩm 50.000 đ
      const m = app.shop.registerMerchant(app.db.get("SELECT * FROM users WHERE id = ?", seller.user.id), {
        kind: "HOUSEHOLD", business_name: "Hộ KD", registration_no: "1", tax_code: "0109999101", province: "Hà Nội", ward: "Phường Cầu Giấy", ship_fee_domestic: 0,
      });
      app.shop.reviewMerchant({ id: adminU.id }, m.id, true);
      const p = (await call("/api/shop/products", { token: seller.token, body: { category: "FASHION", subcategory: "MU_NON", title: "Nón lá", price: 50000, stock: 10 } })).data;
      L.exchange.creditCash(buyer.user.id, 200000n);
      const order = { items: [{ product_id: p.id, qty: 2 }], recipient: { name: "B", phone: "0912345678", address: "Hà Nội" } };

      // Muốn dùng 10.000 điểm nhưng tối đa 10% của 100.000 đ = 10.000 điểm → giảm 10.000 đ
      assert.equal((await call(`/api/loyalty/quote?subtotal=100000`, { token: buyer.token })).data.max_points, "10000");
      const co = (await call("/api/shop/checkout", { token: buyer.token, body: { ...order, use_points: 999999 } })).data;
      assert.equal(co.points_used, "10000");
      assert.equal(co.paid, "90000");
      assert.equal(L.exchange.cash(buyer.user.id).available, 110000n);
      // Hủy đơn → hoàn 90.000 đ và 10.000 điểm
      await call(`/api/shop/orders/${co.orders[0].id}/cancel`, { token: buyer.token, body: {} });
      assert.equal(L.exchange.cash(buyer.user.id).available, 200000n);
      assert.equal((await call("/api/loyalty", { token: buyer.token })).data.balance, "10000");

      // Đơn hoàn tất: người mua +10 điểm/1.000 đ, người bán +5 điểm/1.000 đ; người bán vẫn nhận đủ tiền (sàn chịu giảm giá)
      const co2 = (await call("/api/shop/checkout", { token: buyer.token, body: { ...order, use_points: 5000 } })).data;
      await call(`/api/shop/orders/${co2.orders[0].id}/ship`, { token: seller.token, body: { carrier: "GHN", tracking_no: "X" } });
      await call(`/api/shop/orders/${co2.orders[0].id}/confirm`, { token: buyer.token, body: {} });
      assert.equal((await call("/api/loyalty", { token: buyer.token })).data.balance, String(10000 - 5000 + 1000));
      assert.equal((await call("/api/loyalty", { token: seller.token })).data.balance, String(20000 + 500));
      assert.equal(L.exchange.cash(seller.user.id).available, 100000n - 3000n);

      // Không có API chuyển điểm hay rút điểm ra tiền
      assert.equal((await call("/api/loyalty/transfer", { token: buyer.token, body: { to: "x", amount: 1 } })).status, 404);
      // Quản trị điều chỉnh có lý do, ghi nhật ký
      const admin = (await call("/api/auth/login", { body: { email: "ad@t.vn", password: "Password1!" } })).data;
      assert.equal((await call("/api/admin/loyalty/adjust", { token: admin.token, body: { email: "buyer@t.vn", delta: 500, note: "" } })).status, 400);
      assert.equal((await call("/api/admin/loyalty/adjust", { token: admin.token, body: { email: "buyer@t.vn", delta: -100000, note: "thu hồi" } })).status, 409);
      assert.equal((await call("/api/admin/loyalty/adjust", { token: admin.token, body: { email: "buyer@t.vn", delta: 500, note: "Bù sự cố" } })).status, 200);
      assert.equal((await call("/api/loyalty", { token: buyer.token })).data.history[0].reason_label, "Sàn điều chỉnh");
    } finally {
      server.close();
    }
  });
});
