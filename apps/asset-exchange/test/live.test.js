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
};

// Đọc Server-Sent Events từ một phản hồi fetch
function sse(res) {
  const events = [];
  const waiters = [];
  const reader = res.body.getReader();
  let buf = "";
  (async () => {
    for (;;) {
      const { value, done } = await reader.read().catch(() => ({ done: true }));
      if (done) break;
      buf += Buffer.from(value).toString();
      let i;
      while ((i = buf.indexOf("\n\n")) >= 0) {
        const block = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const ev = /^event: (.+)$/m.exec(block)?.[1];
        const data = /^data: (.+)$/m.exec(block)?.[1];
        if (ev) {
          events.push({ ev, data: JSON.parse(data) });
          for (const w of waiters.splice(0)) w();
        }
      }
    }
  })();
  return {
    events,
    reader,
    async next(name) {
      for (;;) {
        const k = events.findIndex((e) => e.ev === name);
        if (k >= 0) return events.splice(k, 1)[0].data;
        await new Promise((r) => waiters.push(r));
      }
    },
  };
}

describe("Live / họp chợ / gọi video (signaling)", () => {
  it("phân quyền phát, chuyển tín hiệu, live đôi, chặn liên hệ trong bình luận", async () => {
    const app = createApp({ config: { ...config, mediaDir: mkdtempSync(join(tmpdir(), "tvn-live-")) }, db: openDb(":memory:") });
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
    const streams = [];
    try {
      const reg = async (email, role) => (await call("/api/auth/register", { body: { full_name: email.split("@")[0], email, password: "Password1!", role } })).data;
      const owner = await reg("owner@t.vn", "OWNER");
      const v1 = await reg("v1@t.vn");
      const v2 = await reg("v2@t.vn");
      app.db.run("UPDATE users SET kyc_status = 'VERIFIED'");
      const spv = app.ledger.createSpv(null, { company_name: "S", tax_code: "1", bank_custodian_name: "B" });
      const asset = app.ledger.submitAsset(owner.user.id, { asset_type: "ANTIQUE", title: "Bình gốm", valuation_amount: 100_000_000 });
      app.ledger.approveAsset(null, asset.id, { spv_id: spv });

      // Người chưa có tài sản niêm yết không được phát live
      assert.equal((await call("/api/live", { token: v1.token, body: { kind: "LIVE", asset_id: asset.id } })).status, 403);
      const live = (await call("/api/live", { token: owner.token, body: { kind: "LIVE", asset_id: asset.id, title: "Giới thiệu bình gốm" } })).data;
      assert.equal((await call("/api/live")).data.length, 1);

      const join = async (u) => {
        const j = (await call(`/api/live/${live.id}/join`, { token: u.token, body: {} })).data;
        const res = await fetch(`${base}/api/live/${live.id}/events?token=${j.token}`);
        const s = sse(res);
        streams.push(s);
        return { ...j, s };
      };
      const host = await join(owner);
      assert.equal(host.role, "speaker");
      const a = await join(v1);
      assert.equal(a.role, "viewer");
      assert.equal((await host.s.next("peer-joined")).peer_id, a.peer_id);
      const b = await join(v2);

      // Tín hiệu người xem → người phát được chuyển; người xem ↔ người xem bị chặn
      assert.equal((await call(`/api/live/${live.id}/signal`, { body: { token: a.token, to: host.peer_id, data: { sdp: { type: "offer", sdp: "x" } } } })).status, 200);
      const sig = await host.s.next("signal");
      assert.equal(sig.from, a.peer_id);
      assert.equal((await call(`/api/live/${live.id}/signal`, { body: { token: a.token, to: b.peer_id, data: {} } })).status, 403);
      assert.equal((await call(`/api/live/${live.id}/signal`, { body: { token: "sai", to: host.peer_id, data: {} } })).status, 403);

      // Bình luận: chặn số điện thoại, cho qua câu hỏi bình thường
      assert.equal((await call(`/api/live/${live.id}/chat`, { token: v1.token, body: { token: a.token, body: "zalo em 0901234567" } })).status, 422);
      assert.equal((await call(`/api/live/${live.id}/chat`, { token: v1.token, body: { token: a.token, body: "Bình này niên đại bao nhiêu ạ?" } })).status, 200);
      assert.equal((await b.s.next("chat")).body, "Bình này niên đại bao nhiêu ạ?");

      // Live đôi: chủ phiên mời 1 người lên sóng; người thứ 2 thì vượt giới hạn
      assert.equal((await call(`/api/live/${live.id}/role`, { token: v1.token, body: { token: a.token, peer_id: b.peer_id, role: "speaker" } })).status, 403);
      assert.equal((await call(`/api/live/${live.id}/role`, { token: owner.token, body: { token: host.token, peer_id: a.peer_id, role: "speaker" } })).status, 200);
      assert.deepEqual(await b.s.next("role"), { peer_id: a.peer_id, role: "speaker" });
      assert.equal((await call(`/api/live/${live.id}/role`, { token: owner.token, body: { token: host.token, peer_id: b.peer_id, role: "speaker" } })).status, 409);

      // Chủ phiên rời → phiên kết thúc với mọi người
      assert.equal((await call(`/api/live/${live.id}/leave`, { body: { token: host.token } })).status, 200);
      await b.s.next("ended");
      assert.equal((await call("/api/live")).data.length, 0);

      // Gọi video nhóm từ tin nhắn: chỉ người trong cuộc trò chuyện được vào
      const conv = (await call("/api/conversations", { token: v1.token, body: { user_id: owner.user.id } })).data;
      const c = (await call(`/api/conversations/${conv.id}/call`, { token: v1.token, body: {} })).data;
      assert.equal((await call(`/api/conversations/${conv.id}/messages`, { token: owner.token })).data.active_call, c.id);
      assert.equal((await call(`/api/live/${c.id}/join`, { token: v2.token, body: {} })).status, 404);
      const cj = (await call(`/api/live/${c.id}/join`, { token: owner.token, body: {} })).data;
      assert.equal(cj.role, "speaker");
      assert.ok(cj.ice_servers.length > 0);
      // Cuộc gọi không hiện trong danh sách live công khai
      assert.equal((await call("/api/live")).data.length, 0);
    } finally {
      for (const s of streams) s.reader.cancel().catch(() => {});
      server.close();
      server.closeAllConnections();
    }
  });
});
