import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer, request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { totpCode } from "../src/auth.js";
import { openDb } from "../src/db.js";
import { createApp } from "../src/server.js";

const base = {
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

async function boot(extra) {
  const app = createApp({ config: { ...base, ...extra, mediaDir: mkdtempSync(join(tmpdir(), "tvn-adm-")) }, db: openDb(":memory:") });
  const server = createServer(app.handler).listen(0);
  const url = `http://127.0.0.1:${server.address().port}`;
  const call = async (path, { token, body, headers = {} } = {}) => {
    const res = await fetch(url + path, {
      method: body !== undefined ? "POST" : "GET",
      headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }), ...headers },
      body: body && JSON.stringify(body),
    });
    const ct = res.headers.get("content-type") || "";
    return { status: res.status, data: ct.includes("json") ? await res.json() : await res.text() };
  };
  // fetch() bỏ qua header Host, nên dùng http.request khi cần giả lập tên miền
  const rawGet = (path, host, token) =>
    new Promise((resolve, reject) => {
      const r = request(`${url}${path}`, { headers: { Host: host, ...(token && { Authorization: `Bearer ${token}` }) } }, (res) => {
        let d = "";
        res.on("data", (c) => (d += c));
        res.on("end", () => resolve({ status: res.statusCode, data: d }));
      });
      r.on("error", reject);
      r.end();
    });
  const u = app.ledger.registerUser({ full_name: "Ad", email: "ad@t.vn", password: "Password1!" });
  app.db.run("UPDATE users SET role = 'ADMIN', kyc_status = 'VERIFIED' WHERE id = ?", u.id);
  return { app, server, call, rawGet };
}

describe("Cổng quản trị & xác thực 2 lớp", () => {
  it("bắt buộc 2FA: mật khẩu thôi không đủ quyền quản trị; bật 2FA rồi đăng nhập kèm mã", async () => {
    const { app, server, call } = await boot({ adminRequire2fa: true });
    try {
      const login = (otp) => call("/api/auth/login", { body: { email: "ad@t.vn", password: "Password1!", otp } });
      const t1 = (await login()).data.token;
      const blocked = await call("/api/admin/overview", { token: t1 });
      assert.equal(blocked.status, 403);
      assert.equal(blocked.data.code, "ADMIN_MFA");
      const me = (await call("/api/me", { token: t1 })).data;
      assert.equal(me.user.role, "INVESTOR"); // chưa qua 2FA: chỉ là người dùng thường
      assert.deepEqual(me.admin, { active: false, reason: "MFA", totp_enabled: false, mfa: false });
      // Người không phải admin không bật 2FA quản trị được
      const inv = (await call("/api/auth/register", { body: { full_name: "I", email: "i@t.vn", password: "Password1!" } })).data;
      assert.equal((await call("/api/admin-auth/2fa/setup", { token: inv.token, body: {} })).status, 403);

      const { secret } = (await call("/api/admin-auth/2fa/setup", { token: t1, body: {} })).data;
      assert.equal((await call("/api/admin-auth/2fa/enable", { token: t1, body: { code: "000000" } })).status, 401);
      const en = (await call("/api/admin-auth/2fa/enable", { token: t1, body: { code: totpCode(secret) } })).data;
      assert.equal((await call("/api/admin/overview", { token: en.token })).status, 200);
      // Đã bật 2FA: phiên chỉ có mật khẩu không được đổi khóa, cũng không vào quản trị
      assert.equal((await call("/api/admin-auth/2fa/setup", { token: t1, body: {} })).status, 403);
      assert.equal((await call("/api/admin/overview", { token: (await login()).data.token })).status, 403);
      assert.equal((await login("123456")).status, 401);
      const ok = await login(totpCode(secret));
      assert.equal(ok.data.mfa, true);
      assert.equal((await call("/api/admin/overview", { token: ok.data.token })).status, 200);
      // Quyền admin ở API khác (ẩn bài, kết thúc live…) cũng bị khóa khi chưa qua 2FA
      assert.equal((await call("/api/me", { token: (await login()).data.token })).data.user.role, "INVESTOR");
      assert.ok(app.db.get("SELECT 1 FROM audit_logs WHERE action = 'ADMIN_2FA_ENABLED'"));
    } finally {
      server.close();
    }
  });

  it("tên miền quản trị riêng và danh sách IP được phép", async () => {
    const { server, call, rawGet } = await boot({ adminHost: "admin.tokenvn.vn", adminIpAllowlist: ["127.0.0.1", "::ffff:127.0.0.1"] });
    try {
      const t = (await call("/api/auth/login", { body: { email: "ad@t.vn", password: "Password1!" } })).data.token;
      assert.equal((await call("/api/admin/overview", { token: t })).data.code, "ADMIN_HOST");
      assert.equal((await rawGet("/api/admin/overview", "admin.tokenvn.vn", t)).status, 200);
      // Trang /admin không mở được từ tên miền chính
      assert.equal((await call("/admin")).status, 404);
      const page = await rawGet("/", "admin.tokenvn.vn");
      assert.match(page.data, /data-portal="admin"/);
    } finally {
      server.close();
    }
    const b = await boot({ adminIpAllowlist: ["10.0.0.9"] });
    try {
      const t = (await b.call("/api/auth/login", { body: { email: "ad@t.vn", password: "Password1!" } })).data.token;
      assert.equal((await b.call("/api/admin/overview", { token: t })).data.code, "ADMIN_IP");
      assert.match((await b.call("/admin")).data, /data-portal="admin"/);
    } finally {
      b.server.close();
    }
  });
});
