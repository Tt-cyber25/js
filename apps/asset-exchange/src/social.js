// Cộng đồng: bài viết quảng bá (chữ/ảnh/video), phòng thảo luận theo tài sản, tin nhắn riêng.
// Quy tắc cốt lõi: KHÔNG được trao đổi thông tin liên hệ (SĐT, email, địa chỉ cụ thể, Zalo/WeChat/Telegram…,
// đường link, số tài khoản) để giao dịch ngoài sàn — cho tới khi hợp đồng mua token đã hoàn tất.
import { randomUUID, createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { HttpError } from "./auth.js";

export const SOCIAL_SCHEMA = `
CREATE TABLE IF NOT EXISTS posts (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL REFERENCES users(id),
  asset_id TEXT NOT NULL REFERENCES assets(id),
  body TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','HIDDEN','DELETED')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_posts_feed ON posts(status, created_at);
CREATE TABLE IF NOT EXISTS media (
  id TEXT PRIMARY KEY,
  uploader_id TEXT NOT NULL REFERENCES users(id),
  post_id TEXT REFERENCES posts(id),
  kind TEXT NOT NULL CHECK (kind IN ('IMAGE','VIDEO')),
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_media_post ON media(post_id);
CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('DIRECT','ROOM')),
  asset_id TEXT REFERENCES assets(id),
  user_a TEXT REFERENCES users(id),
  user_b TEXT REFERENCES users(id),
  last_message_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_conv_direct ON conversations(user_a, user_b) WHERE kind = 'DIRECT';
CREATE UNIQUE INDEX IF NOT EXISTS uq_conv_room ON conversations(asset_id) WHERE kind = 'ROOM';
CREATE TABLE IF NOT EXISTS messages (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id TEXT NOT NULL REFERENCES conversations(id),
  sender_id TEXT NOT NULL REFERENCES users(id),
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_msg_conv ON messages(conversation_id, seq);
CREATE TABLE IF NOT EXISTS conversation_reads (
  conversation_id TEXT NOT NULL REFERENCES conversations(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  last_seq INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (conversation_id, user_id)
);
CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  reporter_id TEXT NOT NULL REFERENCES users(id),
  target_type TEXT NOT NULL CHECK (target_type IN ('POST','MESSAGE')),
  target_id TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  snapshot TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','RESOLVED')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

// ---------------- Bộ lọc thông tin liên hệ ----------------
const DIGIT_WORDS = {
  khong: "0", linh: "0", mot: "1", hai: "2", ba: "3", bon: "4", tu: "4", nam: "5", lam: "5",
  sau: "6", bay: "7", tam: "8", chin: "9",
  zero: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9",
};
const SOCIAL_WORDS = [
  "zalo", "zl", "wechat", "weixin", "wx", "telegram", "tele", "t\\.me", "viber", "whatsapp", "wa\\.me",
  "facebook", "fb", "messenger", "m\\.me", "instagram", "insta", "ig", "tiktok", "skype", "kakao", "kakaotalk",
  "line id", "discord", "signal app", "gmail", "yahoo", "hotmail", "icloud",
  "sdt", "so dt", "so dien thoai", "dien thoai lien he", "dt lien he", "lh", "hotline", "phone",
  "lien he truc tiep", "lien lac truc tiep", "giao dich ngoai", "ngoai san", "inbox rieng", "ib rieng", "ket ban",
];
const SOCIAL_RE = new RegExp(`(?:^|[^a-z0-9])(?:${SOCIAL_WORDS.join("|").replace(/ /g, "\\s*")})(?=$|[^a-z0-9])`);
// Bắt cả kiểu viết tách chữ "z a l o", "t.e.l.e.g.r.a.m"
const COMPACT_WORDS = ["zalo", "wechat", "telegram", "whatsapp", "facebook", "instagram", "gmail", "hotmail", "skype", "kakaotalk", "sodienthoai", "viber", "tiktok"];
const MONEY_RE = /^\d{1,3}(?:[.,]\d{3})+$/;

export function normalizeForScan(text) {
  return String(text ?? "")
    .normalize("NFKC")
    .replace(/[​-‏⁠﻿­]/g, "")
    .replace(/[đĐ]/g, "d")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

/** Trả về danh sách loại thông tin liên hệ phát hiện được (rỗng = sạch). */
export function detectContactInfo(text) {
  const found = new Set();
  const s = normalizeForScan(text);
  if (!s.trim()) return [];

  // 1) Số điện thoại / số tài khoản / CCCD: chuỗi >= 9 chữ số (kể cả viết bằng chữ, chèn dấu cách/chấm, chữ "o" thay số 0)
  const words = s
    // bỏ ngày tháng (12/11/2026) và giờ (10:30, 10h30) để không nhầm thành số điện thoại
    .replace(/(?<!\d)(?:0?[1-9]|[12]\d|3[01])[/-](?:0?[1-9]|1[0-2])[/-](?:19|20)\d{2}(?!\d)/g, " ; ")
    .replace(/(?<!\d)(?:[01]?\d|2[0-3])[:h][0-5]\d(?!\d)/g, " ; ")
    .replace(/[a-z]+/g, (w) => DIGIT_WORDS[w] ?? w);
  const digitish = words.replace(/o(?=\s*\d)|(?<=\d\s*)o/g, "0");
  for (const m of digitish.matchAll(/\+?\d(?:[\s.\-_,/()·*:]{0,3}\d)+/g)) {
    const run = m[0].trim();
    const digits = run.replace(/\D/g, "");
    if (digits.length < 9) continue;
    // Số tiền viết có dấu phân cách hàng nghìn (1.000.000.000) thì cho qua
    const money = run.split(/\s+/).every((x) => MONEY_RE.test(x) && !x.startsWith("0") && !x.startsWith("84"));
    if (money) continue;
    found.add("số điện thoại / số tài khoản");
  }

  // 2) Email (kể cả "a còng", "(at)", "chấm com")
  if (
    /[a-z0-9._%+-]\s*@\s*[a-z0-9-]+/.test(s) ||
    /[a-z0-9._%+-]+(?:\s*\(at\)|\s*\[at\]|\s+at\s+|\s+a\s?cong\s+|\s+a\s?moc\s+)[a-z0-9-]+\s*(?:\.|\(dot\)|\[dot\]|\sdot\s|\scham\s)\s*(?:com|vn|net|org|edu|gov|info|biz|io)(?=$|[^a-z])/.test(s)
  ) {
    found.add("email");
  }
  // 3) Đường link / website
  if (
    /(?:https?:\/\/|www\.)/.test(s) ||
    /[a-z0-9-]{2,}(?:\.|\s*(?:\(dot\)|\[dot\]|\sdot\s|\scham\s)\s*)(?:com|vn|net|org|info|biz|io|xyz|site|online|store|shop|top|asia|link|gg|cc)(?=$|[^a-z0-9])/.test(s)
  ) {
    found.add("đường link / website");
  }
  // 4) Mạng xã hội / ứng dụng nhắn tin / lời mời liên hệ ngoài sàn
  const compact = s.replace(/[^a-z0-9]/g, "");
  if (SOCIAL_RE.test(s) || COMPACT_WORDS.some((w) => compact.includes(w))) {
    found.add("mạng xã hội, ứng dụng nhắn tin hoặc lời mời liên hệ riêng (Zalo, WeChat, Telegram…)");
  }
  // 5) Địa chỉ cụ thể: chỉ được nêu tới cấp xã/phường, quận/huyện, tỉnh/thành phố.
  //    Chặn số nhà, tên đường/phố/ngõ/hẻm, thôn/xóm/ấp/tổ dân phố, tên tòa nhà/chung cư/khu đô thị.
  const orig = String(text ?? "").normalize("NFKC");
  if (
    /(?:^|[^a-z0-9])(?:so nha|nha so)\s*\d/.test(s) ||
    /(?:^|[^a-z0-9])so\s*\d+[a-z]?(?:\s*[/-]\s*\d+[a-z]?)*\s*,?\s*(?:duong|pho|ngo|ngach|hem|kiet|thon|xom)(?=$|[^a-z])/.test(s) ||
    /(?:^|[^a-z0-9])(?:ngo|ngach|hem|kiet)\s*(?:so\s*)?\d+/.test(s) ||
    /(?:^|[^a-z0-9/])\d+[a-z]?(?:\/\d+[a-z]?)*\s*,?\s*(?:duong|pho)\s+[a-z]/.test(s) ||
    /(?:^|[^a-z0-9])dia chi\s*[:=]?\s*(?:so\s*)?\d/.test(s) ||
    /(?:^|[^\p{L}\d])(?:[đĐ]ường|[pP]hố|[nN]gõ|[nN]gách|[hH]ẻm|[kK]iệt)\s+(?!(?:[tT]ỉnh|[qQ]uốc|[hH]uyện|[hH]ương|[lL]iên|[cC]ao|[lL]ớn|[cC]hính)(?:\s|$|[^\p{L}]))\p{Lu}/u.test(orig) ||
    /(?:^|[^\p{L}\d])(?:[tT]hôn|[xX]óm|[ấẤ]p|[bB]ản|[tT]ổ dân phố|[tT]ổ|[cC]hung cư|[tT]òa nhà|[tT]oà nhà|[kK]hu đô thị|KĐT|[cC]ăn hộ số|[pP]hòng số)\s+[\p{Lu}\d]/u.test(orig)
  ) {
    found.add("địa chỉ cụ thể (chỉ được ghi tới xã/phường, huyện, tỉnh)");
  }
  return [...found];
}

// ---------------- Xử lý ảnh/video ----------------
const IMAGE_MAX = 5 * 1024 * 1024;
export const MIME_OK = { "image/jpeg": "IMAGE", "image/png": "IMAGE", "video/mp4": "VIDEO", "video/webm": "VIDEO" };

function sniff(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buf.length > 12 && buf.subarray(4, 8).toString("latin1") === "ftyp") return "video/mp4";
  if (buf.length > 4 && buf.readUInt32BE(0) === 0x1a45dfa3) return "video/webm";
  return null;
}

// Xóa EXIF/XMP/IPTC/bình luận khỏi JPEG (có thể chứa tọa độ GPS = địa chỉ nhà, tên, số máy…)
export function stripJpeg(buf) {
  const out = [buf.subarray(0, 2)];
  let i = 2;
  while (i < buf.length) {
    if (buf[i] !== 0xff) throw new Error("bad jpeg");
    let j = i;
    while (buf[j + 1] === 0xff) j++;
    const marker = buf[j + 1];
    if (marker === 0xda) {
      out.push(buf.subarray(i));
      return Buffer.concat(out);
    }
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      out.push(buf.subarray(i, j + 2));
      i = j + 2;
      continue;
    }
    if (j + 3 >= buf.length) throw new Error("bad jpeg");
    const len = buf.readUInt16BE(j + 2);
    const end = j + 2 + len;
    if (len < 2 || end > buf.length) throw new Error("bad jpeg");
    const drop = marker === 0xfe || marker === 0xe1 || (marker >= 0xe3 && marker <= 0xed) || marker === 0xef;
    if (!drop) out.push(buf.subarray(i, end));
    i = end;
  }
  throw new Error("bad jpeg");
}

const PNG_KEEP = new Set(["IHDR", "PLTE", "IDAT", "IEND", "tRNS", "gAMA", "cHRM", "sRGB", "iCCP", "sBIT", "pHYs", "bKGD", "acTL", "fcTL", "fdAT"]);
export function stripPng(buf) {
  const out = [buf.subarray(0, 8)];
  let i = 8;
  while (i + 12 <= buf.length) {
    const len = buf.readUInt32BE(i);
    const type = buf.subarray(i + 4, i + 8).toString("latin1");
    const end = i + 12 + len;
    if (end > buf.length) throw new Error("bad png");
    if (PNG_KEEP.has(type)) out.push(buf.subarray(i, end));
    i = end;
    if (type === "IEND") return Buffer.concat(out);
  }
  throw new Error("bad png");
}

// ---------------- Nghiệp vụ ----------------
export function createSocial(db, config) {
  db.exec(SOCIAL_SCHEMA);
  if (!db.raw.prepare("PRAGMA table_info(media)").all().some((c) => c.name === "product_id")) {
    db.exec("ALTER TABLE media ADD COLUMN product_id TEXT");
  }
  // Các module khác (Chợ) đăng ký thêm: ai được tải ảnh, và khi nào được mở khóa liên hệ
  const hooks = { canUpload: [], unlock: [] };
  const mediaDir = config.mediaDir;
  mkdirSync(mediaDir, { recursive: true });
  const videoMax = (config.maxVideoMb ?? 30) * 1024 * 1024;
  const LISTED = "('FUNDING','ACTIVE','HALTED_PLANNING')";

  const userName = (id) => db.get("SELECT full_name FROM users WHERE id = ?", id)?.full_name ?? "—";

  // Chỉ người đã có tài sản được duyệt niêm yết mới được đăng bài quảng bá
  const listedAssetsOf = (user) =>
    user.role === "ADMIN"
      ? db.all(`SELECT id, asset_code, title FROM assets WHERE status IN ${LISTED} ORDER BY asset_code`)
      : db.all(`SELECT id, asset_code, title FROM assets WHERE owner_id = ? AND status IN ${LISTED} ORDER BY asset_code`, user.id);
  const canPost = (user) => listedAssetsOf(user).length > 0;
  const requirePoster = (user) => {
    if (!canPost(user)) throw new HttpError(403, "Chỉ chủ tài sản đã được duyệt niêm yết mới được đăng bài quảng bá", "NOT_LISTED_OWNER");
  };

  // Hợp đồng mua token đã hoàn tất: đã thanh toán xong mua sơ cấp, hoặc đã khớp lệnh mua trên sàn
  const boughtFrom = (buyerId, ownerId) =>
    !!db.get(
      `SELECT 1 FROM assets a WHERE a.owner_id = ? AND (
         EXISTS (SELECT 1 FROM transactions t WHERE t.asset_id = a.id AND t.user_id = ? AND t.type = 'BUY_PRIMARY' AND t.status = 'COMPLETED')
         OR EXISTS (SELECT 1 FROM trades tr WHERE tr.asset_id = a.id AND tr.buyer_id = ?)) LIMIT 1`,
      ownerId,
      buyerId,
      buyerId,
    );
  const unlockedPair = (a, b) => boughtFrom(a, b) || hooks.unlock.some((f) => f(a, b));
  const contactUnlocked = (conv) => conv.kind === "DIRECT" && (unlockedPair(conv.user_a, conv.user_b) || unlockedPair(conv.user_b, conv.user_a));
  const canUpload = (user) => canPost(user) || hooks.canUpload.some((f) => f(user));
  const requireUploader = (user) => {
    if (!canUpload(user)) throw new HttpError(403, "Chỉ chủ tài sản đã niêm yết hoặc người bán đã xác minh mới được tải ảnh/video", "NOT_LISTED_OWNER");
  };

  const blockedRecently = (userId) =>
    db.get(
      "SELECT COUNT(*) AS n FROM audit_logs WHERE actor_id = ? AND action = 'CONTACT_INFO_BLOCKED' AND created_at > ?",
      userId,
      new Date(Date.now() - 60 * 60 * 1000).toISOString(),
    ).n;

  function guardText(userId, text, where, entityId) {
    if (blockedRecently(userId) >= 5) {
      throw new HttpError(429, "Bạn đã nhiều lần cố gửi thông tin liên hệ. Chức năng gửi tạm khóa 1 giờ.", "CONTACT_MUTED");
    }
    const found = detectContactInfo(text);
    if (found.length) {
      db.audit(userId, "CONTACT_INFO_BLOCKED", where, entityId, { types: found });
      throw new HttpError(
        422,
        `Không được chia sẻ ${found.join(", ")}. Mọi liên hệ và giao dịch phải thông qua sàn cho tới khi hợp đồng mua token hoàn tất.`,
        "CONTACT_INFO_BLOCKED",
      );
    }
  }

  // ----- Ảnh / video -----
  async function uploadMedia(user, declaredMime, buf) {
    requireUploader(user);
    const mime = String(declaredMime || "").split(";")[0].trim().toLowerCase();
    if (!MIME_OK[mime]) throw new HttpError(415, "Chỉ nhận ảnh JPEG/PNG hoặc video MP4/WebM");
    if (sniff(buf) !== mime) throw new HttpError(415, "Nội dung tệp không khớp định dạng khai báo");
    const kind = MIME_OK[mime];
    if (kind === "IMAGE" && buf.length > IMAGE_MAX) throw new HttpError(413, "Ảnh tối đa 5 MB");
    if (kind === "VIDEO" && buf.length > videoMax) throw new HttpError(413, `Video tối đa ${config.maxVideoMb ?? 30} MB`);
    if (db.get("SELECT COUNT(*) AS n FROM media WHERE uploader_id = ? AND post_id IS NULL AND product_id IS NULL", user.id).n >= 20) {
      throw new HttpError(429, "Quá nhiều tệp chưa đăng. Hãy đăng bài hoặc thử lại sau.");
    }
    let data = buf;
    try {
      if (mime === "image/jpeg") data = stripJpeg(buf);
      else if (mime === "image/png") data = stripPng(buf);
    } catch {
      throw new HttpError(400, "Tệp ảnh bị lỗi");
    }
    const id = randomUUID();
    await writeFile(join(mediaDir, id), data);
    db.run(
      "INSERT INTO media (id, uploader_id, kind, mime, size, sha256) VALUES (?,?,?,?,?,?)",
      id,
      user.id,
      kind,
      mime,
      data.length,
      createHash("sha256").update(data).digest("hex"),
    );
    return { id, kind, mime, size: data.length };
  }

  const publicMedia = (id) =>
    db.get(
      `SELECT m.* FROM media m LEFT JOIN posts p ON p.id = m.post_id LEFT JOIN shop_products sp ON sp.id = m.product_id
        WHERE m.id = ? AND (p.status = 'ACTIVE' OR sp.status = 'ACTIVE')`,
      id,
    );
  const mediaPath = (id) => join(mediaDir, id);

  // ----- Bài viết -----
  function createPost(user, input) {
    requirePoster(user);
    const assetId = String(input.asset_id || "");
    if (!listedAssetsOf(user).some((a) => a.id === assetId)) throw new HttpError(403, "Bạn chỉ được quảng bá tài sản của mình đã được niêm yết");
    const body = String(input.body ?? "").trim();
    if (body.length > 3000) throw new HttpError(400, "Nội dung tối đa 3.000 ký tự");
    const ids = Array.isArray(input.media_ids) ? input.media_ids.map(String) : [];
    if (ids.length > 6) throw new HttpError(400, "Tối đa 6 ảnh/video mỗi bài");
    if (!body && !ids.length) throw new HttpError(400, "Bài viết cần có nội dung hoặc ảnh/video");
    guardText(user.id, body, "posts", null);
    return db.tx(() => {
      for (const mid of ids) {
        if (!db.get("SELECT 1 FROM media WHERE id = ? AND uploader_id = ? AND post_id IS NULL AND product_id IS NULL", mid, user.id)) {
          throw new HttpError(400, "Tệp đính kèm không hợp lệ hoặc đã dùng");
        }
      }
      const id = randomUUID();
      db.run("INSERT INTO posts (id, author_id, asset_id, body) VALUES (?,?,?,?)", id, user.id, assetId, body);
      ids.forEach((mid, i) => db.run("UPDATE media SET post_id = ?, position = ? WHERE id = ?", id, i, mid));
      db.audit(user.id, "POST_CREATED", "posts", id, { asset_id: assetId, media: ids.length });
      return { id };
    });
  }

  function listPosts({ assetId, viewer, limit = 30, before } = {}) {
    const where = ["p.status = 'ACTIVE'"];
    const params = [];
    if (assetId) {
      where.push("p.asset_id = ?");
      params.push(assetId);
    }
    if (before) {
      where.push("p.created_at < ?");
      params.push(String(before));
    }
    return db
      .all(
        `SELECT p.*, a.asset_code, a.title AS asset_title, a.owner_id, u.full_name AS author_name, u.role AS author_role
           FROM posts p JOIN assets a ON a.id = p.asset_id JOIN users u ON u.id = p.author_id
          WHERE ${where.join(" AND ")} ORDER BY p.created_at DESC, p.rowid DESC LIMIT ?`,
        ...params,
        Math.min(Number(limit) || 30, 50),
      )
      .map((p) => ({
        id: p.id,
        body: p.body,
        created_at: p.created_at,
        asset_id: p.asset_id,
        asset_code: p.asset_code,
        asset_title: p.asset_title,
        author_id: p.author_id,
        author_name: p.author_name,
        author_badge: p.author_role === "ADMIN" ? "Sàn TokenVN" : p.author_id === p.owner_id ? "Chủ tài sản" : "",
        media: db.all("SELECT id, kind, mime FROM media WHERE post_id = ? ORDER BY position", p.id),
        can_delete: !!viewer && (viewer.id === p.author_id || viewer.role === "ADMIN"),
      }));
  }

  async function deletePost(user, postId, { hide = false } = {}) {
    const p = db.get("SELECT * FROM posts WHERE id = ? AND status <> 'DELETED'", postId);
    if (!p || (p.author_id !== user.id && user.role !== "ADMIN")) throw new HttpError(404, "Không tìm thấy bài viết");
    const status = hide && user.role === "ADMIN" ? "HIDDEN" : "DELETED";
    db.run("UPDATE posts SET status = ? WHERE id = ?", status, p.id);
    db.audit(user.id, status === "HIDDEN" ? "POST_HIDDEN" : "POST_DELETED", "posts", p.id, {});
    if (status === "DELETED") {
      for (const m of db.all("SELECT id FROM media WHERE post_id = ?", p.id)) await unlink(mediaPath(m.id)).catch(() => {});
    }
  }

  // ----- Trò chuyện -----
  function conversationFor(user, convId) {
    const c = db.get("SELECT * FROM conversations WHERE id = ?", convId);
    if (!c) throw new HttpError(404, "Không tìm thấy cuộc trò chuyện");
    if (c.kind === "DIRECT" && c.user_a !== user.id && c.user_b !== user.id) throw new HttpError(404, "Không tìm thấy cuộc trò chuyện");
    if (c.kind === "ROOM" && !db.get(`SELECT 1 FROM assets WHERE id = ? AND status IN ${LISTED}`, c.asset_id)) {
      throw new HttpError(404, "Phòng thảo luận đã đóng");
    }
    return c;
  }

  function openDirect(user, otherId, assetId) {
    otherId = String(otherId || "");
    if (!otherId || otherId === user.id) throw new HttpError(400, "Người nhận không hợp lệ");
    if (!db.get("SELECT 1 FROM users WHERE id = ?", otherId)) throw new HttpError(404, "Không tìm thấy người dùng");
    const [a, b] = [user.id, otherId].sort();
    return db.tx(() => {
      const c = db.get("SELECT id FROM conversations WHERE kind = 'DIRECT' AND user_a = ? AND user_b = ?", a, b);
      if (c) return { id: c.id };
      const id = randomUUID();
      const asset = assetId ? db.get(`SELECT id FROM assets WHERE id = ? AND status IN ${LISTED}`, String(assetId)) : null;
      db.run("INSERT INTO conversations (id, kind, asset_id, user_a, user_b) VALUES (?,?,?,?,?)", id, "DIRECT", asset?.id ?? null, a, b);
      return { id };
    });
  }

  function openRoom(assetId) {
    const a = db.get(`SELECT id FROM assets WHERE (id = ? OR asset_code = ?) AND status IN ${LISTED}`, String(assetId), String(assetId));
    if (!a) throw new HttpError(404, "Tài sản chưa niêm yết nên chưa có phòng thảo luận");
    return db.tx(() => {
      const c = db.get("SELECT id FROM conversations WHERE kind = 'ROOM' AND asset_id = ?", a.id);
      if (c) return { id: c.id };
      const id = randomUUID();
      db.run("INSERT INTO conversations (id, kind, asset_id) VALUES (?,?,?)", id, "ROOM", a.id);
      return { id };
    });
  }

  function convView(user, c) {
    const other = c.kind === "DIRECT" ? (c.user_a === user.id ? c.user_b : c.user_a) : null;
    const asset = c.asset_id ? db.get("SELECT id, asset_code, title, owner_id FROM assets WHERE id = ?", c.asset_id) : null;
    const last = db.get("SELECT body, sender_id, created_at, seq FROM messages WHERE conversation_id = ? ORDER BY seq DESC LIMIT 1", c.id);
    const read = db.get("SELECT last_seq FROM conversation_reads WHERE conversation_id = ? AND user_id = ?", c.id, user.id)?.last_seq ?? 0n;
    return {
      id: c.id,
      kind: c.kind,
      title: c.kind === "ROOM" ? `Phòng thảo luận ${asset?.asset_code ?? ""}` : userName(other),
      other_user_id: other,
      other_is_owner: !!other && !!db.get(`SELECT 1 FROM assets WHERE owner_id = ? AND status IN ${LISTED}`, other),
      asset: asset && { id: asset.id, asset_code: asset.asset_code, title: asset.title },
      contact_unlocked: contactUnlocked(c),
      last_message: last ? { body: last.body.slice(0, 120), created_at: last.created_at, mine: last.sender_id === user.id } : null,
      unread: last ? db.get("SELECT COUNT(*) AS n FROM messages WHERE conversation_id = ? AND seq > ? AND sender_id <> ?", c.id, read, user.id).n : 0n,
    };
  }

  function listConversations(user) {
    return db
      .all(
        "SELECT * FROM conversations WHERE kind = 'DIRECT' AND (user_a = ? OR user_b = ?) AND last_message_at IS NOT NULL ORDER BY last_message_at DESC LIMIT 100",
        user.id,
        user.id,
      )
      .map((c) => convView(user, c));
  }

  function unreadTotal(user) {
    return db.get(
      `SELECT COUNT(*) AS n FROM messages m JOIN conversations c ON c.id = m.conversation_id
        LEFT JOIN conversation_reads r ON r.conversation_id = c.id AND r.user_id = ?
        WHERE c.kind = 'DIRECT' AND (c.user_a = ? OR c.user_b = ?) AND m.sender_id <> ? AND m.seq > COALESCE(r.last_seq, 0)`,
      user.id,
      user.id,
      user.id,
      user.id,
    ).n;
  }

  function getMessages(user, convId, after = 0) {
    const c = conversationFor(user, convId);
    const afterSeq = /^\d+$/.test(String(after)) ? BigInt(after) : 0n;
    const rows = db.all(
      `SELECT m.seq, m.sender_id, m.body, m.created_at, u.full_name FROM messages m JOIN users u ON u.id = m.sender_id
        WHERE m.conversation_id = ? AND m.seq > ? ORDER BY m.seq DESC LIMIT 200`,
      c.id,
      afterSeq,
    );
    rows.reverse();
    const owner = c.asset_id ? db.get("SELECT owner_id FROM assets WHERE id = ?", c.asset_id)?.owner_id : null;
    if (rows.length) {
      db.run(
        `INSERT INTO conversation_reads (conversation_id, user_id, last_seq) VALUES (?,?,?)
         ON CONFLICT(conversation_id, user_id) DO UPDATE SET last_seq = MAX(last_seq, excluded.last_seq)`,
        c.id,
        user.id,
        rows.at(-1).seq,
      );
    }
    return {
      conversation: convView(user, c),
      messages: rows.map((m) => ({
        seq: m.seq,
        body: m.body,
        created_at: m.created_at,
        mine: m.sender_id === user.id,
        sender_id: m.sender_id,
        sender_name: m.full_name,
        sender_badge: m.sender_id === owner ? "Chủ tài sản" : "",
      })),
    };
  }

  function sendMessage(user, convId, text) {
    const c = conversationFor(user, convId);
    const body = String(text ?? "").trim();
    if (!body) throw new HttpError(400, "Tin nhắn trống");
    if (body.length > 2000) throw new HttpError(400, "Tin nhắn tối đa 2.000 ký tự");
    // Phòng chung luôn lọc; tin nhắn riêng chỉ mở khi một bên đã hoàn tất mua token tài sản của bên kia
    if (!contactUnlocked(c)) guardText(user.id, body, "conversations", c.id);
    return db.tx(() => {
      const r = db.run("INSERT INTO messages (conversation_id, sender_id, body) VALUES (?,?,?)", c.id, user.id, body);
      db.run("UPDATE conversations SET last_message_at = datetime('now') WHERE id = ?", c.id);
      return { seq: r.lastInsertRowid };
    });
  }

  // ----- Báo cáo vi phạm -----
  function report(user, input) {
    const type = input.target_type === "POST" ? "POST" : input.target_type === "MESSAGE" ? "MESSAGE" : null;
    if (!type) throw new HttpError(400, "Loại báo cáo không hợp lệ");
    const targetId = String(input.target_id || "");
    let snapshot = "";
    if (type === "POST") {
      const p = db.get("SELECT body FROM posts WHERE id = ? AND status = 'ACTIVE'", targetId);
      if (!p) throw new HttpError(404, "Không tìm thấy bài viết");
      snapshot = p.body;
    } else {
      const m = db.get("SELECT * FROM messages WHERE seq = ?", /^\d+$/.test(targetId) ? BigInt(targetId) : -1n);
      if (!m) throw new HttpError(404, "Không tìm thấy tin nhắn");
      conversationFor(user, m.conversation_id); // chỉ người trong cuộc mới báo cáo được
      snapshot = `${userName(m.sender_id)}: ${m.body}`;
    }
    const id = randomUUID();
    db.run(
      "INSERT INTO reports (id, reporter_id, target_type, target_id, reason, snapshot) VALUES (?,?,?,?,?,?)",
      id,
      user.id,
      type,
      targetId,
      String(input.reason ?? "").slice(0, 500),
      snapshot.slice(0, 3000),
    );
    for (const a of db.all("SELECT id FROM users WHERE role = 'ADMIN'")) db.notify(a.id, "Có báo cáo vi phạm mới", `${type === "POST" ? "Bài viết" : "Tin nhắn"} bị báo cáo. Xem mục Quản trị → Kiểm duyệt.`, "WARNING");
    return { id };
  }

  const listReports = () =>
    db.all(
      `SELECT r.*, u.full_name AS reporter_name, p.status AS post_status FROM reports r JOIN users u ON u.id = r.reporter_id
         LEFT JOIN posts p ON r.target_type = 'POST' AND p.id = r.target_id
        ORDER BY r.status = 'OPEN' DESC, r.created_at DESC LIMIT 200`,
    );
  function resolveReport(admin, id) {
    if (!db.get("SELECT 1 FROM reports WHERE id = ?", id)) throw new HttpError(404, "Không tìm thấy báo cáo");
    db.run("UPDATE reports SET status = 'RESOLVED' WHERE id = ?", id);
    db.audit(admin.id, "REPORT_RESOLVED", "reports", id, {});
  }

  return {
    hooks,
    canUpload,
    requireUploader,
    guardText,
    conversationFor,
    listedAssetsOf,
    canPost,
    requirePoster,
    contactUnlocked,
    uploadMedia,
    publicMedia,
    mediaPath,
    createPost,
    listPosts,
    deletePost,
    openDirect,
    openRoom,
    listConversations,
    unreadTotal,
    getMessages,
    sendMessage,
    report,
    listReports,
    resolveReport,
  };
}
