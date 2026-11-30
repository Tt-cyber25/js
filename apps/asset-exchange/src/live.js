// Phát live, live đôi (dual), họp chợ và gọi video nhóm bằng WebRTC.
// Máy chủ chỉ làm "tổng đài" (signaling): chuyển SDP/ICE giữa các bên qua Server-Sent Events.
// Hình/tiếng đi thẳng giữa các thiết bị (mesh), nên giới hạn số người phát và người xem.
// Trạng thái phiên giữ trong bộ nhớ: phiên live tự kết thúc khi máy chủ khởi động lại.
import { randomBytes, randomUUID } from "node:crypto";
import { HttpError } from "./auth.js";

export const LIVE_KINDS = {
  LIVE: { label: "Phát live", maxSpeakers: 2, maxViewers: 20 }, // 2 người phát = live đôi (dual)
  MARKET: { label: "Họp chợ", maxSpeakers: 6, maxViewers: 20 }, // nhiều chủ tài sản cùng giới thiệu
  CALL: { label: "Gọi video nhóm", maxSpeakers: 6, maxViewers: 20 }, // từ một cuộc trò chuyện
};

export function createLive({ db, social, config }) {
  const sessions = new Map();
  const iceServers = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"] }];
  if (config.turnUrl) {
    iceServers.push({ urls: config.turnUrl.split(",").map((u) => u.trim()), username: config.turnUsername, credential: config.turnCredential });
  }

  const userName = (id) => db.get("SELECT full_name FROM users WHERE id = ?", id)?.full_name ?? "—";
  const send = (peer, event, data) => {
    if (peer.res && !peer.res.writableEnded) peer.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
  const broadcast = (s, event, data, exceptId) => {
    for (const p of s.peers.values()) if (p.peerId !== exceptId) send(p, event, data);
  };
  const peerView = (p) => ({ peer_id: p.peerId, user_id: p.userId, name: p.name, role: p.role, badge: p.badge });
  const counts = (s) => {
    let speakers = 0;
    let viewers = 0;
    for (const p of s.peers.values()) p.role === "speaker" ? speakers++ : viewers++;
    return { speakers, viewers };
  };
  const view = (s) => {
    const asset = s.assetId ? db.get("SELECT id, asset_code, title FROM assets WHERE id = ?", s.assetId) : null;
    return {
      id: s.id,
      kind: s.kind,
      kind_label: LIVE_KINDS[s.kind].label,
      title: s.title,
      host_id: s.hostId,
      host_name: userName(s.hostId),
      asset,
      conversation_id: s.conversationId,
      created_at: s.createdAt,
      max_speakers: LIVE_KINDS[s.kind].maxSpeakers,
      ...counts(s),
    };
  };

  function getSession(id) {
    const s = sessions.get(String(id));
    if (!s) throw new HttpError(404, "Phiên live đã kết thúc hoặc không tồn tại");
    return s;
  }
  function peerByToken(s, token) {
    for (const p of s.peers.values()) if (p.token === token) return p;
    throw new HttpError(403, "Bạn không ở trong phiên này");
  }

  function create(user, input) {
    const kind = input.kind === "MARKET" ? "MARKET" : "LIVE";
    social.requirePoster(user); // chỉ chủ tài sản đã niêm yết (hoặc sàn) được phát live / mở họp chợ
    const assetId = String(input.asset_id || "");
    const listed = social.listedAssetsOf(user);
    if (kind === "LIVE" && !listed.some((a) => a.id === assetId)) throw new HttpError(403, "Bạn chỉ được phát live giới thiệu tài sản của mình đã niêm yết");
    const title = String(input.title ?? "").trim().slice(0, 150) || (kind === "MARKET" ? "Phiên họp chợ tài sản" : "Phát live giới thiệu tài sản");
    social.guardText(user.id, title, "live", null);
    const id = randomUUID();
    sessions.set(id, { id, kind, title, hostId: user.id, assetId: listed.some((a) => a.id === assetId) ? assetId : null, conversationId: null, createdAt: new Date().toISOString(), peers: new Map() });
    db.audit(user.id, "LIVE_STARTED", "live", id, { kind, asset_id: assetId || null });
    expireIfEmpty(id);
    return { id };
  }

  // Gọi video nhóm gắn với một cuộc trò chuyện (tin nhắn riêng hoặc phòng thảo luận)
  function startCall(user, conversationId) {
    const conv = social.conversationFor(user, conversationId);
    for (const s of sessions.values()) if (s.kind === "CALL" && s.conversationId === conv.id) return { id: s.id };
    const id = randomUUID();
    sessions.set(id, { id, kind: "CALL", title: "Gọi video nhóm", hostId: user.id, assetId: conv.asset_id ?? null, conversationId: conv.id, createdAt: new Date().toISOString(), peers: new Map() });
    social.sendMessage(user, conv.id, "📹 Tôi vừa bắt đầu cuộc gọi video. Bấm “Tham gia cuộc gọi” ở đầu cuộc trò chuyện để vào.");
    expireIfEmpty(id);
    return { id };
  }
  const activeCallFor = (conversationId) => {
    for (const s of sessions.values()) if (s.kind === "CALL" && s.conversationId === conversationId) return s.id;
    return null;
  };

  // Phiên tạo ra mà không ai vào trong 60 giây thì tự hủy
  const expireIfEmpty = (id) =>
    setTimeout(() => {
      const s = sessions.get(id);
      if (s && s.peers.size === 0) endSession(s);
    }, 60000).unref();

  function list() {
    return [...sessions.values()].filter((s) => s.kind !== "CALL").map(view).sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  function canSpeak(user, s) {
    if (s.kind === "LIVE") return user.id === s.hostId;
    if (s.kind === "MARKET") return user.id === s.hostId || social.canPost(user);
    return true; // CALL: mọi người trong cuộc trò chuyện
  }

  function join(user, id, wantRole) {
    const s = getSession(id);
    if (s.kind === "CALL") social.conversationFor(user, s.conversationId); // chỉ người trong cuộc
    // Một người chỉ giữ một kết nối trong phiên (mở tab mới thì tab cũ bị thay)
    for (const p of [...s.peers.values()]) if (p.userId === user.id) removePeer(s, p, "replaced");
    const k = LIVE_KINDS[s.kind];
    const c = counts(s);
    let role = wantRole !== "viewer" && canSpeak(user, s) && c.speakers < k.maxSpeakers ? "speaker" : "viewer";
    if (user.id === s.hostId && s.kind !== "CALL") role = "speaker";
    if (role === "viewer" && c.viewers >= k.maxViewers) throw new HttpError(429, "Phiên đã đủ người xem");
    const owner = s.assetId ? db.get("SELECT owner_id FROM assets WHERE id = ?", s.assetId)?.owner_id : null;
    const peer = {
      peerId: randomUUID(),
      token: randomBytes(24).toString("base64url"),
      userId: user.id,
      name: user.full_name,
      role,
      badge: user.id === s.hostId ? "Chủ phiên" : user.id === owner ? "Chủ tài sản" : user.role === "ADMIN" ? "Sàn TokenVN" : "",
      res: null,
      timer: null,
    };
    const others = [...s.peers.values()].map(peerView);
    s.peers.set(peer.peerId, peer);
    // Nếu không mở luồng sự kiện trong 20 giây thì coi như đã rời
    peer.timer = setTimeout(() => !peer.res && removePeer(s, peer, "timeout"), 20000).unref();
    broadcast(s, "peer-joined", peerView(peer), peer.peerId);
    return { session: view(s), peer_id: peer.peerId, token: peer.token, role, peers: others, ice_servers: iceServers };
  }

  function attachStream(id, token, req, res) {
    const s = getSession(id);
    const peer = peerByToken(s, String(token || ""));
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive", "X-Accel-Buffering": "no" });
    res.write("retry: 3000\n\n");
    peer.res?.end();
    peer.res = res;
    clearTimeout(peer.timer);
    const ping = setInterval(() => res.write(": ping\n\n"), 20000);
    return new Promise((resolve) => {
      req.on("close", () => {
        clearInterval(ping);
        if (peer.res === res) {
          peer.res = null;
          // Cho 8 giây để kết nối lại (mạng chập chờn) trước khi coi là rời phiên
          peer.timer = setTimeout(() => !peer.res && removePeer(s, peer, "left"), 8000).unref();
        }
        res.end();
        resolve();
      });
    });
  }

  function removePeer(s, peer, reason) {
    if (!s.peers.has(peer.peerId)) return;
    clearTimeout(peer.timer);
    s.peers.delete(peer.peerId);
    if (reason === "replaced") send(peer, "kicked", { reason });
    peer.res?.end();
    broadcast(s, "peer-left", { peer_id: peer.peerId });
    // Chủ phiên live/họp chợ rời đi thì kết thúc; cuộc gọi kết thúc khi không còn ai
    if ((s.kind !== "CALL" && peer.userId === s.hostId && reason !== "replaced") || s.peers.size === 0) endSession(s);
  }

  function endSession(s) {
    if (!sessions.has(s.id)) return;
    sessions.delete(s.id);
    broadcast(s, "ended", {});
    for (const p of s.peers.values()) {
      clearTimeout(p.timer);
      p.res?.end();
    }
    db.audit(s.hostId, "LIVE_ENDED", "live", s.id, { kind: s.kind });
  }

  function signal(id, token, to, data) {
    const s = getSession(id);
    const from = peerByToken(s, String(token || ""));
    const target = s.peers.get(String(to || ""));
    if (!target) throw new HttpError(404, "Người nhận đã rời phiên");
    // Chỉ cho phép kết nối khi một trong hai bên đang phát (người xem không kết nối trực tiếp với nhau)
    if (from.role !== "speaker" && target.role !== "speaker") throw new HttpError(403, "Người xem không kết nối trực tiếp với nhau");
    if (JSON.stringify(data ?? null).length > 64 * 1024) throw new HttpError(413, "Dữ liệu tín hiệu quá lớn");
    send(target, "signal", { from: from.peerId, data });
    return { ok: true };
  }

  function chat(user, id, token, text) {
    const s = getSession(id);
    const peer = peerByToken(s, String(token || ""));
    if (peer.userId !== user.id) throw new HttpError(403, "Không hợp lệ");
    const body = String(text ?? "").trim();
    if (!body) throw new HttpError(400, "Tin nhắn trống");
    if (body.length > 500) throw new HttpError(400, "Tin nhắn tối đa 500 ký tự");
    // Bình luận live là công khai: luôn chặn thông tin liên hệ (trừ cuộc gọi riêng đã mở khóa)
    const conv = s.conversationId ? db.get("SELECT * FROM conversations WHERE id = ?", s.conversationId) : null;
    if (!conv || !social.contactUnlocked(conv)) social.guardText(user.id, body, "live", s.id);
    broadcast(s, "chat", { name: peer.name, badge: peer.badge, body, at: new Date().toISOString() });
    return { ok: true };
  }

  function raiseHand(id, token) {
    const s = getSession(id);
    const peer = peerByToken(s, String(token || ""));
    for (const p of s.peers.values()) if (p.userId === s.hostId) send(p, "raise", peerView(peer));
    return { ok: true };
  }

  // Chủ phiên mời người xem lên sóng (live đôi) hoặc mời xuống
  function setRole(user, id, token, peerId, role) {
    const s = getSession(id);
    const me = peerByToken(s, String(token || ""));
    if (me.userId !== s.hostId && user.role !== "ADMIN") throw new HttpError(403, "Chỉ chủ phiên được mời lên sóng");
    const target = s.peers.get(String(peerId || ""));
    if (!target) throw new HttpError(404, "Người này đã rời phiên");
    const next = role === "speaker" ? "speaker" : "viewer";
    if (next === "speaker" && target.role !== "speaker" && counts(s).speakers >= LIVE_KINDS[s.kind].maxSpeakers) {
      throw new HttpError(409, `Phiên ${LIVE_KINDS[s.kind].label.toLowerCase()} tối đa ${LIVE_KINDS[s.kind].maxSpeakers} người phát`);
    }
    if (target.userId === s.hostId && next === "viewer" && s.kind !== "CALL") throw new HttpError(400, "Chủ phiên luôn ở trên sóng");
    target.role = next;
    broadcast(s, "role", { peer_id: target.peerId, role: next });
    return { ok: true };
  }

  function leave(id, token) {
    const s = sessions.get(String(id));
    if (!s) return { ok: true };
    const peer = peerByToken(s, String(token || ""));
    removePeer(s, peer, "left");
    return { ok: true };
  }

  function end(user, id) {
    const s = getSession(id);
    if (user.id !== s.hostId && user.role !== "ADMIN") throw new HttpError(403, "Chỉ chủ phiên hoặc sàn được kết thúc phiên");
    endSession(s);
    return { ok: true };
  }

  return { create, startCall, activeCallFor, list, join, attachStream, signal, chat, raiseHand, setRole, leave, end, sessions };
}
