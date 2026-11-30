// Tắt 2FA của một tài khoản quản trị khi mất điện thoại: node src/admin-2fa-reset.js admin@email
// Chỉ chạy được bởi người có quyền vào máy chủ (Render Shell / máy chạy app). Sau đó đăng nhập /admin và bật 2FA lại.
import { config } from "./config.js";
import { openDb } from "./db.js";

const email = String(process.argv[2] || "").toLowerCase();
if (!email) {
  console.error("Cách dùng: node src/admin-2fa-reset.js <email quản trị>");
  process.exit(1);
}
const db = openDb(config.dbPath);
const u = db.get("SELECT id FROM users WHERE email = ? AND role = 'ADMIN'", email);
if (!u) {
  console.error(`Không tìm thấy tài khoản quản trị ${email}`);
  process.exit(1);
}
db.run("UPDATE users SET totp_secret = NULL, totp_enabled = 0 WHERE id = ?", u.id);
db.audit(null, "ADMIN_2FA_RESET", "users", u.id, { via: "cli" });
console.log(`Đã tắt 2FA của ${email}. Hãy đăng nhập trang /admin và bật lại ngay.`);
