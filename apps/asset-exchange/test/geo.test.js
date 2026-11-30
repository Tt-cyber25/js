import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { openDb } from "../src/db.js";
import { distanceKm } from "../src/geo.js";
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
};

describe("Địa bàn & bộ lọc tài sản", () => {
  it("chỉ công khai tới xã, lọc theo tỉnh/xã, tầm giá, loại, bán kính", async () => {
    const app = createApp({ config: { ...config, mediaDir: mkdtempSync(join(tmpdir(), "tvn-geo-")) }, db: openDb(":memory:") });
    const server = createServer(app.handler).listen(0);
    const base = `http://127.0.0.1:${server.address().port}`;
    const get = async (q) => (await (await fetch(`${base}/api/assets?${new URLSearchParams(q)}`)).json()).map((a) => a.title);
    try {
      const L = app.ledger;
      const owner = L.registerUser({ full_name: "O", email: "o@t.vn", password: "Password1!", role: "OWNER" });
      app.db.run("UPDATE users SET kyc_status = 'VERIFIED'");
      const spv = L.createSpv(null, { company_name: "S", tax_code: "1", bank_custodian_name: "B" });
      const add = (input) => {
        const a = L.submitAsset(owner.id, input);
        L.approveAsset(null, a.id, { spv_id: spv });
        return a;
      };
      // Số nhà / tên đường / thôn trong hồ sơ công khai bị từ chối
      assert.throws(() => L.submitAsset(owner.id, { asset_type: "REAL_ESTATE", title: "Nhà", valuation_amount: 1_000_000_000, province: "Hà Nội", ward: "Số 12 đường Lê Lợi" }), /địa chỉ cụ thể/);
      assert.throws(() => L.submitAsset(owner.id, { asset_type: "REAL_ESTATE", title: "Nhà", valuation_amount: 1_000_000_000, province: "Hà Nội", ward: "Xã Đông Anh", description: "Thôn 3, gọi 0901234567" }), /Hồ sơ công khai/);
      assert.throws(() => L.submitAsset(owner.id, { asset_type: "REAL_ESTATE", title: "Nhà", valuation_amount: 1_000_000_000 }), /Xã\/phường/);

      const viettri = add({ asset_type: "REAL_ESTATE", title: "Đất Việt Trì", valuation_amount: 2_000_000_000, province: "Phú Thọ", ward: "Phường Việt Trì", lat: 21.3227, lng: 105.4019 });
      add({ asset_type: "REAL_ESTATE", title: "Đất Bát Tràng", valuation_amount: 5_000_000_000, token_price: 50_000, province: "Hà Nội", ward: "Xã Bát Tràng", lat: 20.98, lng: 105.91 });
      add({ asset_type: "ANTIQUE", title: "Bình gốm Huế", valuation_amount: 300_000_000, province: "Huế", ward: "Phường Thuận Hóa", lat: 16.46, lng: 107.59 });

      // Tọa độ được làm tròn ~1 km, địa bàn hiển thị tới cấp xã
      const d = await (await fetch(`${base}/api/assets/${viettri.id}`)).json();
      assert.equal(d.lat, 21.32);
      assert.equal(d.lng, 105.4);
      assert.equal(d.geo_label, "Phường Việt Trì, Phú Thọ");

      assert.deepEqual(await get({ province: "ha noi" }), ["Đất Bát Tràng"]); // không phân biệt dấu
      assert.deepEqual(await get({ ward: "bat trang" }), ["Đất Bát Tràng"]);
      assert.deepEqual(await get({ type: "ANTIQUE" }), ["Bình gốm Huế"]);
      assert.deepEqual(await get({ price_min: "20000" }), ["Đất Bát Tràng"]);
      assert.deepEqual((await get({ valuation_max: "2000000000" })).sort(), ["Bình gốm Huế", "Đất Việt Trì"]);
      // Đứng ở Hoàn Kiếm (Hà Nội): trong 20 km chỉ có Bát Tràng; trong 100 km có thêm Việt Trì, sắp theo khoảng cách
      const hk = { lat: "21.03", lng: "105.85" };
      assert.deepEqual(await get({ ...hk, radius_km: "20" }), ["Đất Bát Tràng"]);
      assert.deepEqual(await get({ ...hk, radius_km: "100" }), ["Đất Bát Tràng", "Đất Việt Trì"]);
      assert.ok(Math.abs(distanceKm(21.03, 105.85, 16.46, 107.59) - 540) < 20);
    } finally {
      server.close();
    }
  });
});
