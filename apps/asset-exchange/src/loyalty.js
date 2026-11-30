// Điểm thưởng TVP của sàn TokenVN.
// Điểm KHÔNG phải tiền, KHÔNG mua bằng tiền, KHÔNG chuyển cho người khác, KHÔNG đổi ra tiền mặt.
// Chỉ dùng để giảm giá khi mua hàng trên Chợ (sàn chịu phần giảm giá), giống điểm thưởng của các sàn TMĐT.
import { randomBytes, randomUUID } from "node:crypto";
import { HttpError } from "./auth.js";

export const LOYALTY_SCHEMA = `
CREATE TABLE IF NOT EXISTS loyalty_accounts (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
  ref_code TEXT NOT NULL UNIQUE,
  referrer_id TEXT REFERENCES users(id),
  referral_rewarded INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS loyalty_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES users(id),
  delta INTEGER NOT NULL,
  reason TEXT NOT NULL,
  ref_id TEXT,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_loyalty_user ON loyalty_ledger(user_id, id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_loyalty_once ON loyalty_ledger(user_id, reason, ref_id) WHERE ref_id IS NOT NULL AND reason LIKE 'EARN_%';
`;

export const REASONS = {
  EARN_SHOP_BUY: "Mua hàng trên Chợ",
  EARN_SHOP_SELL: "Bán hàng trên Chợ",
  EARN_ASSET_BUY: "Mua token tài sản sơ cấp",
  EARN_REFERRAL: "Giới thiệu bạn bè",
  EARN_WELCOME: "Thưởng đăng ký qua lời giới thiệu",
  REDEEM_SHOP: "Đổi điểm giảm giá đơn hàng",
  REFUND_SHOP: "Hoàn điểm do đơn bị hủy",
  ADMIN_ADJUST: "Sàn điều chỉnh",
};

export function createLoyalty(db, config) {
  db.exec(LOYALTY_SCHEMA);
  // Quy tắc (cấu hình được qua biến môi trường)
  const rules = {
    point_value_vnd: BigInt(config.tvpValueVnd ?? 1), // 1 điểm = 1 đ khi đổi giảm giá
    shop_buy_per_1000: BigInt(config.tvpShopBuyPer1000 ?? 10), // 10 điểm / 1.000 đ tiền hàng ⇒ ~1%
    shop_sell_per_1000: BigInt(config.tvpShopSellPer1000 ?? 5),
    asset_buy_per_1000: BigInt(config.tvpAssetBuyPer1000 ?? 2),
    referral_bonus: BigInt(config.tvpReferralBonus ?? 20000),
    welcome_bonus: BigInt(config.tvpWelcomeBonus ?? 10000),
    max_redeem_bps: BigInt(config.tvpMaxRedeemBps ?? 1000), // tối đa 10% tiền hàng mỗi lần mua
  };

  function account(userId) {
    let a = db.get("SELECT * FROM loyalty_accounts WHERE user_id = ?", userId);
    if (!a) {
      let code;
      do code = `TVN${randomBytes(4).toString("hex").toUpperCase()}`;
      while (db.get("SELECT 1 FROM loyalty_accounts WHERE ref_code = ?", code));
      db.run("INSERT INTO loyalty_accounts (user_id, ref_code) VALUES (?,?)", userId, code);
      a = db.get("SELECT * FROM loyalty_accounts WHERE user_id = ?", userId);
    }
    return a;
  }

  /** Ghi biến động điểm. Cộng điểm cùng lý do + mã tham chiếu chỉ một lần (chống cộng trùng). */
  function post(userId, delta, reason, refId = null, note = "") {
    if (delta === 0n) return false;
    return db.tx(() => {
      const a = account(userId);
      if (reason.startsWith("EARN_") && refId && db.get("SELECT 1 FROM loyalty_ledger WHERE user_id = ? AND reason = ? AND ref_id = ?", userId, reason, refId)) return false;
      if (a.balance + delta < 0n) throw new HttpError(409, "Không đủ điểm TVP", "INSUFFICIENT_POINTS");
      db.run("UPDATE loyalty_accounts SET balance = balance + ? WHERE user_id = ?", delta, userId);
      db.run("INSERT INTO loyalty_ledger (user_id, delta, reason, ref_id, note) VALUES (?,?,?,?,?)", userId, delta, reason, refId, String(note).slice(0, 200));
      if (delta > 0n) db.notify(userId, "Bạn nhận được điểm TVP", `+${delta} điểm – ${REASONS[reason] ?? reason}.`, "INFO");
      return true;
    });
  }

  const per1000 = (amount, rate) => (BigInt(amount) / 1000n) * rate;

  // ---- Sự kiện tích điểm ----
  function onShopOrderCompleted(o, sellerUserId) {
    post(o.buyer_id, per1000(o.subtotal, rules.shop_buy_per_1000), "EARN_SHOP_BUY", o.id);
    post(sellerUserId, per1000(o.subtotal, rules.shop_sell_per_1000), "EARN_SHOP_SELL", o.id);
  }
  function onPrimaryPurchase(t) {
    post(t.user_id, per1000(t.fiat_amount, rules.asset_buy_per_1000), "EARN_ASSET_BUY", t.id);
  }
  // Giới thiệu: thưởng khi người được giới thiệu hoàn tất eKYC (chống tạo tài khoản ảo)
  function attachReferral(userId, refCode) {
    const code = String(refCode || "").trim().toUpperCase();
    if (!code) return;
    const ref = db.get("SELECT user_id FROM loyalty_accounts WHERE ref_code = ?", code);
    if (!ref || ref.user_id === userId) return;
    account(userId);
    db.run("UPDATE loyalty_accounts SET referrer_id = ? WHERE user_id = ? AND referrer_id IS NULL", ref.user_id, userId);
  }
  function onKycVerified(userId) {
    const a = db.get("SELECT * FROM loyalty_accounts WHERE user_id = ?", userId);
    if (!a?.referrer_id || Number(a.referral_rewarded)) return;
    db.run("UPDATE loyalty_accounts SET referral_rewarded = 1 WHERE user_id = ?", userId);
    post(a.referrer_id, rules.referral_bonus, "EARN_REFERRAL", userId);
    post(userId, rules.welcome_bonus, "EARN_WELCOME", userId);
  }

  // ---- Đổi điểm ----
  /** Số điểm tối đa dùng được cho một khoản tiền hàng. */
  function maxRedeem(userId, subtotal) {
    const capVnd = (BigInt(subtotal) * rules.max_redeem_bps) / 10000n;
    const byCap = capVnd / rules.point_value_vnd;
    const bal = account(userId).balance;
    return bal < byCap ? bal : byCap;
  }

  function summary(userId) {
    const a = account(userId);
    return {
      balance: a.balance,
      ref_code: a.ref_code,
      referred: db.get("SELECT COUNT(*) AS n FROM loyalty_accounts WHERE referrer_id = ?", userId).n,
      rules,
      history: db.all("SELECT delta, reason, ref_id, note, created_at FROM loyalty_ledger WHERE user_id = ? ORDER BY id DESC LIMIT 100", userId).map((h) => ({ ...h, reason_label: REASONS[h.reason] ?? h.reason })),
    };
  }

  function adminAdjust(admin, email, delta, note) {
    const u = db.get("SELECT id FROM users WHERE email = ?", String(email || "").toLowerCase());
    if (!u) throw new HttpError(404, "Không tìm thấy người dùng");
    if (!/^-?\d{1,12}$/.test(String(delta))) throw new HttpError(400, "Số điểm không hợp lệ");
    const reason = String(note || "").trim();
    if (!reason) throw new HttpError(400, "Cần ghi lý do điều chỉnh");
    post(u.id, BigInt(delta), "ADMIN_ADJUST", randomUUID(), reason);
    db.audit(admin.id, "LOYALTY_ADJUSTED", "loyalty_accounts", u.id, { delta: String(delta), note: reason });
  }

  const stats = () => ({
    outstanding: db.get("SELECT COALESCE(SUM(balance),0) AS s FROM loyalty_accounts").s,
    issued: db.get("SELECT COALESCE(SUM(delta),0) AS s FROM loyalty_ledger WHERE delta > 0").s,
    redeemed: db.get("SELECT COALESCE(-SUM(delta),0) AS s FROM loyalty_ledger WHERE reason = 'REDEEM_SHOP'").s,
    holders: db.get("SELECT COUNT(*) AS n FROM loyalty_accounts WHERE balance > 0").n,
    rules,
  });

  return { rules, account, post, onShopOrderCompleted, onPrimaryPurchase, attachReferral, onKycVerified, maxRedeem, summary, adminAdjust, stats, newId: randomUUID };
}
