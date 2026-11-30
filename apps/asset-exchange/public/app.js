// TokenVN – SPA thuần (không framework), mobile-first.
// An toàn: mọi dữ liệu động đều đi qua esc() trước khi chèn HTML; không dùng inline script/handler (CSP).

const $app = document.getElementById("app");
const PORTAL = document.body.dataset.portal === "admin" ? "admin" : "app";
// Cổng quản trị dùng phiên riêng (sessionStorage, tự hết khi đóng tab), tách khỏi phiên của app
const store = PORTAL === "admin" ? sessionStorage : localStorage;
const state = { mode: localStorage.getItem("tvn_mode") === "sell" ? "sell" : "buy", isMerchant: false, admin: null, token: store.getItem("tvn_token"), me: null, meta: null, unread: 0, chatUnread: 0, poll: null, onMarket: null, es: null };

// ---------- tiện ích ----------
const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const big = (v) => {
  try {
    return BigInt(v ?? 0);
  } catch {
    return 0n;
  }
};
const num = (v) => big(v).toLocaleString("vi-VN");
const vnd = (v) => `${num(v)} đ`;
const pct = (bps) => `${(Number(bps || 0) / 100).toLocaleString("vi-VN", { maximumFractionDigits: 2 })}%`;
const ratio = (a, b) => (big(b) === 0n ? 0 : Number((big(a) * 10000n) / big(b)) / 100);
const date = (s) => (s ? new Date(`${String(s).replace(" ", "T")}${String(s).includes("Z") ? "" : "Z"}`).toLocaleString("vi-VN") : "");

const STATUS = {
  PENDING_REVIEW: "Chờ thẩm định",
  DRAFT: "Cần bổ sung",
  FUNDING: "Đang gọi vốn",
  ACTIVE: "Đang vận hành",
  HALTED_PLANNING: "Tạm ngừng GD",
  FUNDING_FAILED: "Gọi vốn thất bại",
  DELISTED: "Đã hủy niêm yết",
};
const TX = {
  BUY_PRIMARY: "Mua sơ cấp",
  DIVIDEND: "Cổ tức",
  REFUND: "Hoàn tiền",
  EXIT_PAYOUT: "Tất toán",
  OWNER_DISBURSEMENT: "Giải ngân chủ TS",
  DEPOSIT: "Nạp tiền",
  WITHDRAWAL: "Rút tiền",
  RENT_PAYMENT: "Tiền thuê",
};
const TXST = {
  PENDING: "Chờ thanh toán",
  COMPLETED: "Hoàn tất",
  AWAITING_PAYOUT: "Chờ chi",
  EXPIRED: "Hết hạn",
  CANCELLED: "Đã hủy",
  REFUNDED: "Đã hoàn",
  FAILED: "Lỗi",
};
const PROPOSAL = {
  VALUE_ADD_5_10_PERCENT: "Nâng giá trị (thưởng 5–10%)",
  FULL_EXIT_SALE: "Bán toàn bộ tài sản",
  BUYBACK_DELISTING: "Chủ cũ chuộc lại",
};
const PST = { VOTING: "Đang biểu quyết", APPROVED: "Đã thông qua", REJECTED: "Bị bác bỏ", EXECUTED: "Đã thực hiện" };
const pill = (s, label) => `<span class="pill st-${esc(s)}">${esc(label ?? STATUS[s] ?? s)}</span>`;

async function api(path, { method = "GET", body } = {}) {
  const headers = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  const res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  if (res.status === 401 && state.token && !path.startsWith("/api/auth")) {
    setToken(null);
  }
  const data = res.headers.get("content-type")?.includes("json") ? await res.json() : await res.text();
  if (!res.ok) throw Object.assign(new Error(data?.error || `Lỗi ${res.status}`), { code: data?.code, status: res.status });
  return data;
}

function setToken(t) {
  state.token = t;
  if (t) store.setItem("tvn_token", t);
  else {
    store.removeItem("tvn_token");
    state.me = null;
    state.admin = null;
    state.isMerchant = false;
  }
}

let toastTimer;
function toast(msg, err = false) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.className = `show${err ? " err" : ""}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.className = "";
  }, 3200);
}

const $modal = document.getElementById("modal");
function openModal(html) {
  $modal.innerHTML = `<div class="sheet">${html}</div>`;
  $modal.classList.remove("hidden");
  applyDynamic($modal);
  $modal.querySelector("input,select,textarea")?.focus();
}
function closeModal() {
  $modal.classList.add("hidden");
  $modal.innerHTML = "";
}
$modal.addEventListener("click", (e) => {
  if (e.target === $modal) closeModal();
});

// Đặt chiều rộng thanh tiến độ qua CSSOM (CSP chặn thuộc tính style inline)
function applyDynamic(root = document) {
  for (const el of root.querySelectorAll("[data-w]")) el.style.width = `${Math.max(0, Math.min(100, Number(el.dataset.w)))}%`;
  for (const el of root.querySelectorAll("[data-left]")) el.style.left = `${Number(el.dataset.left)}%`;
}

function render(html) {
  $app.innerHTML = html;
  applyDynamic($app);
  window.scrollTo(0, 0);
}

const loading = () => render('<div class="card muted">Đang tải…</div>');
const needLogin = () =>
  render(`<div class="card"><h2>Vui lòng đăng nhập</h2><p class="muted">Bạn cần đăng nhập để xem mục này.</p><a class="btn" href="#/account">Đăng nhập / Đăng ký</a></div>`);

// ---------- điều hướng ----------
function navBar() {
  const r = location.hash || "#/";
  const items = [
    ["#/board", "📊", "Bảng giá", (x) => x === "#/" || x.startsWith("#/board")],
    ["#/market", "🏛️", "Gọi vốn", (x) => x.startsWith("#/market") || x.startsWith("#/asset")],
    ["#/shop", "🛍️", "Chợ", (x) => ["#/shop", "#/product", "#/cart", "#/orders", "#/merchant"].some((k) => x.startsWith(k))],
    ["#/trade", "⚡", "Giao dịch", (x) => x.startsWith("#/trade")],
    ["#/portfolio", "💼", "Tài sản", (x) => x.startsWith("#/portfolio") || x.startsWith("#/pay")],
    ["#/community", "💬", "Cộng đồng", (x) => x.startsWith("#/community") || x.startsWith("#/chat") || x.startsWith("#/live"), state.chatUnread],
  ];
  items.push(["#/account", "👤", "Tài khoản", (x) => x.startsWith("#/account") || x.startsWith("#/list-asset")]);
  if (state.mode === "sell" && canSell()) {
    items.splice(0, items.length,
      ["#/seller", "📈", "Tổng quan", (x) => x === "#/" || x.startsWith("#/seller")],
      ["#/orders/merchant", "📦", "Đơn bán", (x) => x.startsWith("#/orders")],
      ["#/merchant", "🏪", "Sản phẩm", (x) => x.startsWith("#/merchant") || x.startsWith("#/product")],
      ["#/list-asset", "🏛️", "Niêm yết", (x) => x.startsWith("#/list-asset") || x.startsWith("#/asset")],
      ["#/live", "🔴", "Live", (x) => x.startsWith("#/live")],
      ["#/community/inbox", "💬", "Tin nhắn", (x) => x.startsWith("#/community") || x.startsWith("#/chat"), state.chatUnread],
      ["#/account", "👤", "Tài khoản", (x) => x.startsWith("#/account")],
    );
  }
  if (PORTAL === "admin") {
    items.splice(0, items.length,
      ["#/admin/assets", "🛡️", "Tài sản", (x) => x === "#/" || x === "#/admin" || x.startsWith("#/admin/assets")],
      ["#/admin/kyc", "🪪", "eKYC", (x) => x.startsWith("#/admin/kyc")],
      ["#/admin/shop", "🛍️", "Chợ", (x) => x.startsWith("#/admin/shop")],
      ["#/admin/reports", "⚑", "Kiểm duyệt", (x) => x.startsWith("#/admin/reports")],
      ["#/admin/batches", "💸", "Chi trả", (x) => x.startsWith("#/admin/batches")],
      ["#/admin/audit", "📜", "Nhật ký", (x) => x.startsWith("#/admin/audit") || x.startsWith("#/admin/loyalty") || x.startsWith("#/admin/spv")],
    );
  }
  document.getElementById("bottomnav").innerHTML = items
    .map(([h, ic, l, test, badge]) => `<a href="${h}" class="${test(r) ? "active" : ""}"><span class="ic">${ic}</span>${l}${badge > 0 ? `<span class="badge">${esc(badge)}</span>` : ""}</a>`)
    .join("");
  const bell = `<a class="bell" href="#/notifications" aria-label="Thông báo">🔔${state.unread > 0 ? `<span class="badge">${esc(state.unread)}</span>` : ""}</a>`;
  const toggle = PORTAL === "app" && canSell() ? `<button class="btn sm ${state.mode === "sell" ? "gold" : "ghost"}" data-action="toggle-mode">${state.mode === "sell" ? "🏪 Đang bán" : "🛒 Đang mua"} ⇄</button>` : "";
  const adminBits = PORTAL === "admin" && state.me ? `<a class="btn sm ghost" href="/">Về app</a><button class="btn sm ghost" data-action="logout">Đăng xuất</button>` : "";
  document.getElementById("topbar-right").innerHTML = state.me
    ? `<div class="row">${toggle}${PORTAL === "app" ? bell : ""}<span class="pill">${esc(state.me.full_name)}</span>${adminBits}</div>`
    : `<a class="btn sm gold" href="#/account">Đăng nhập</a>`;
}

// Luồng giá thời gian thực (SSE): báo mã nào vừa có thay đổi để màn hình đang mở tự cập nhật
function startStream() {
  if (state.es || !window.EventSource) return;
  state.es = new EventSource("/api/stream");
  let timer;
  const pendingIds = new Set();
  state.es.addEventListener("market", (e) => {
    for (const id of JSON.parse(e.data)) pendingIds.add(id);
    clearTimeout(timer);
    timer = setTimeout(() => {
      const ids = [...pendingIds];
      pendingIds.clear();
      state.onMarket?.(ids);
    }, 120);
  });
}

const canSell = () => !!state.me && (state.isMerchant || state.me.role === "OWNER" || !!state.admin);

async function refreshMe() {
  if (!state.token) {
    state.me = null;
    return;
  }
  try {
    const r = await api("/api/me");
    state.me = r.user;
    state.unread = Number(r.unread);
    state.chatUnread = Number(r.chat_unread || 0);
    state.isMerchant = !!r.is_merchant;
    state.admin = r.admin;
  } catch {
    setToken(null);
  }
}

async function router() {
  clearInterval(state.poll);
  state.onMarket = null;
  state.chatPoll = null;
  state.liveCleanup?.();
  state.liveCleanup = null;
  document.body.classList.remove("has-buybar");
  closeModal();
  const [pathPart, qs = ""] = location.hash.replace(/^#\/?/, "").split("?");
  const [path, ...rest] = pathPart.split("/");
  const arg = rest.map(decodeURIComponent);
  navBar();
  try {
    if (PORTAL === "admin") {
      if (!state.me) return viewAdminLogin();
      if (!state.admin) return render('<div class="card notice critical">Tài khoản này không có quyền quản trị. <a href="/">Về app</a></div>');
      if (!state.admin.active) return viewAdminGate();
      if (path === "" || path === "admin") return await viewAdmin(arg[0] || "assets");
    } else if (path === "admin") {
      return render('<div class="card"><h2>Trang quản trị đã tách riêng</h2><p>Đăng nhập tại <a href="/admin">trang quản trị</a> bằng mật khẩu và mã xác thực 2 lớp.</p></div>');
    } else if (path === "" && state.mode === "sell" && canSell()) {
      return await viewSeller();
    }
    if (path === "seller") await viewSeller();
    else if (path === "" || path === "board") await viewBoard(new URLSearchParams(qs));
    else if (path === "market") await viewMarket(new URLSearchParams(qs));
    else if (path === "trade") await viewTrade(arg[0]);
    else if (path === "asset") await viewAsset(arg[0], arg[1] || "overview");
    else if (path === "pay") await viewPay(arg[0]);
    else if (path === "portfolio") await viewPortfolio();
    else if (path === "notifications") await viewNotifications();
    else if (path === "account") await viewAccount(new URLSearchParams(qs));
    else if (path === "list-asset") await viewListAsset();
    else if (path === "admin") await viewAdmin(arg[0] || "assets");
    else if (path === "cert") await viewCert(arg[0]);
    else if (path === "community") await viewCommunity(arg[0] || "feed");
    else if (path === "chat") await viewChat(arg[0]);
    else if (path === "shop") await viewShop(new URLSearchParams(qs));
    else if (path === "product") await viewProduct(arg[0]);
    else if (path === "cart") await viewCart();
    else if (path === "orders") await viewOrders(arg[0] || "buyer");
    else if (path === "merchant") await viewMerchant();
    else if (path === "live") await (arg[0] ? viewLiveRoom(arg[0]) : viewCommunity("live"));
    else render('<div class="card">Không tìm thấy trang.</div>');
  } catch (e) {
    render(`<div class="card notice critical">${esc(e.message)}</div>`);
  }
}

// ---------- Thị trường ----------
function assetCard(a) {
  const t = state.meta.asset_types[a.asset_type] || {};
  const sold = ratio(a.sold_tokens, a.total_tokens);
  const soft = ratio(a.min_funding_tokens, a.total_tokens);
  return `<a class="card asset-card" href="#/asset/${esc(a.id)}">
    <div class="cover t-${esc(a.asset_type)}">
      <span class="emoji">${esc(t.icon || "◆")}</span>
      <div class="row"><span class="code">${esc(a.asset_code)}</span>${pill(a.status)}</div>
    </div>
    <div class="asset-body">
      <div class="small muted">${esc(t.label)} · 📍 ${esc(a.geo_label || a.location)}${a.distance_km != null ? ` · cách ${esc(String(a.distance_km).replace(".", ","))} km` : ""}</div>
      <h3>${esc(a.title)}</h3>
      <div class="tags">${a.tags.map((x) => `<span class="tag">${esc(x)}</span>`).join("")}</div>
      <div class="kv"><span>Giá token</span><b>${vnd(a.last_price)}</b></div>
      <div class="kv"><span>${esc(t.incomeLabel || "Thu nhập")} / năm (ước tính)</span><b class="up">${pct(a.expected_yield_bps)}</b></div>
      <div class="kv"><span>Định giá</span><b>${vnd(a.valuation_amount)}</b></div>
      ${
        a.status === "FUNDING"
          ? `<div class="progress"><div data-w="${sold}"></div></div>
             <div class="small muted">Đã gọi vốn ${sold}% · Ngưỡng tối thiểu ${soft}%</div>`
          : ""
      }
    </div></a>`;
}

const FILTER_KEYS = ["type", "q", "province", "ward", "price_min", "price_max", "valuation_min", "valuation_max", "radius_km", "lat", "lng"];
let geoCache = null;

async function viewMarket(qs) {
  const f = Object.fromEntries(FILTER_KEYS.map((k) => [k, qs.get(k) || ""]));
  const params = new URLSearchParams(Object.entries(f).filter(([, v]) => v));
  const [list, locs] = await Promise.all([api(`/api/assets?${params}`), geoCache ?? api("/api/assets-locations")]);
  geoCache = locs;
  const types = Object.entries(state.meta.asset_types);
  const withType = (type) => `#/market?${new URLSearchParams(Object.entries({ ...f, type }).filter(([, v]) => v))}`;
  const active = ["province", "ward", "price_min", "price_max", "valuation_min", "valuation_max", "radius_km"].filter((k) => f[k]).length;
  const provinces = [...new Set([...state.meta.provinces, ...locs.map((l) => l.province)])];
  const wards = [...new Set(locs.filter((l) => !f.province || l.province === f.province).map((l) => l.ward).filter(Boolean))];
  const opt = (v, label, cur) => `<option value="${esc(v)}" ${v === cur ? "selected" : ""}>${esc(label)}</option>`;
  render(`
    <section class="card">
      <h1>Số hóa & đầu tư chia nhỏ tài sản thực</h1>
      <p class="muted small">Bất động sản, bằng sáng chế, công nghệ, tài sản trí tuệ, tác phẩm sáng tạo và đồ cổ — mỗi tài sản được đặt trong một Công ty SPV,
      tiền đi thẳng vào tài khoản phong tỏa ngân hàng, sổ cái minh bạch và có lưu vết kiểm toán.</p>
      <form data-form="search">
        <div class="row"><input name="q" placeholder="Tìm theo tên, mã, địa bàn…" value="${esc(f.q)}" /><button class="btn">Tìm</button></div>
        <details class="filters" ${active ? "open" : ""}><summary>Bộ lọc${active ? ` (${active})` : ""}</summary>
          <div class="grid">
            <div class="field"><label>Tỉnh / thành phố</label><select name="province"><option value="">Tất cả</option>${provinces.map((p) => opt(p, p, f.province)).join("")}</select></div>
            <div class="field"><label>Xã / phường</label><input name="ward" list="ward-list" value="${esc(f.ward)}" placeholder="vd: Bát Tràng" /><datalist id="ward-list">${wards.map((w) => `<option value="${esc(w)}"></option>`).join("")}</datalist></div>
            <div class="field"><label>Giá token từ (đ)</label><input name="price_min" type="number" min="0" step="1000" value="${esc(f.price_min)}" /></div>
            <div class="field"><label>Giá token đến (đ)</label><input name="price_max" type="number" min="0" step="1000" value="${esc(f.price_max)}" /></div>
            <div class="field"><label>Định giá từ (đ)</label><input name="valuation_min" type="number" min="0" step="1000000" value="${esc(f.valuation_min)}" /></div>
            <div class="field"><label>Định giá đến (đ)</label><input name="valuation_max" type="number" min="0" step="1000000" value="${esc(f.valuation_max)}" /></div>
            <div class="field"><label>Bán kính quanh tôi</label><select name="radius_km">${opt("", "Không giới hạn", f.radius_km)}${["5", "10", "20", "50", "100", "200"].map((k) => opt(k, `${k} km`, f.radius_km)).join("")}</select>
              <input type="hidden" name="lat" value="${esc(f.lat)}" /><input type="hidden" name="lng" value="${esc(f.lng)}" />
              <div class="small muted">${f.lat ? "📍 Đang dùng vị trí của bạn (chỉ để tính khoảng cách, không lưu)." : "Chọn bán kính rồi bấm Áp dụng: trình duyệt sẽ hỏi quyền vị trí."}</div></div>
          </div>
          <div class="row"><button class="btn sm">Áp dụng</button><a class="btn sm ghost" href="#/market">Xóa lọc</a></div>
        </details>
      </form>
    </section>
    <div class="chips">
      <a class="chip ${f.type ? "" : "active"}" href="${withType("")}">Tất cả</a>
      ${types.map(([k, t]) => `<a class="chip ${f.type === k ? "active" : ""}" href="${withType(k)}">${t.icon} ${esc(t.label)}</a>`).join("")}
    </div>
    <p class="small muted">${list.length} tài sản${f.lat ? " · sắp xếp theo khoảng cách" : ""}. Vị trí chỉ hiển thị tới xã/phường, khoảng cách tính gần đúng (±1 km).</p>
    <div class="grid three">${list.map(assetCard).join("") || '<div class="card muted">Chưa có tài sản phù hợp.</div>'}</div>`);
}

function myPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("Trình duyệt không hỗ trợ định vị"));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude.toFixed(2), lng: p.coords.longitude.toFixed(2) }),
      () => reject(new Error("Không lấy được vị trí. Hãy cho phép quyền vị trí cho trang này.")),
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 },
    );
  });
}

// ---------- Chi tiết tài sản ----------
function priceChart(points) {
  if (points.length < 2) return '<p class="muted small">Chưa đủ dữ liệu giao dịch để vẽ biểu đồ giá.</p>';
  const ys = points.map((p) => Number(p.price));
  const min = Math.min(...ys) * 0.98;
  const max = Math.max(...ys) * 1.02;
  const W = 320;
  const H = 120;
  const xy = ys.map((y, i) => [(i / (ys.length - 1)) * (W - 30) + 28, H - 14 - ((y - min) / (max - min || 1)) * (H - 28)]);
  const line = xy.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const area = `28,${H - 14} ${line} ${xy.at(-1)[0].toFixed(1)},${H - 14}`;
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Biểu đồ giá token">
    <line class="axis" x1="28" y1="${H - 14}" x2="${W}" y2="${H - 14}"/>
    <polygon class="area" points="${area}"/><polyline class="line" points="${line}"/>
    <text x="0" y="12">${esc(Math.round(max).toLocaleString("vi-VN"))}</text>
    <text x="0" y="${H - 16}">${esc(Math.round(min).toLocaleString("vi-VN"))}</text>
  </svg>`;
}

function voteBlock(p, a) {
  const agree = ratio(p.tally.agree, a.total_tokens);
  const dis = ratio(p.tally.disagree, a.total_tokens);
  const thr = Number(p.approval_threshold_bps) / 100;
  const canVote = state.me && p.status === "VOTING" && !p.my_vote && a.my_holding && big(a.my_holding.available_tokens) + big(a.my_holding.locked_tokens) > 0n;
  return `<div class="card">
    <div class="row"><b>${esc(p.title)}</b> ${pill(p.status === "APPROVED" || p.status === "EXECUTED" ? "ACTIVE" : p.status === "REJECTED" ? "HALTED_PLANNING" : "FUNDING", PST[p.status])}</div>
    <div class="small muted">${esc(PROPOSAL[p.proposal_type])} · Người đề xuất: ${esc(p.proposer_name)} · Hạn: ${esc(date(p.deadline))}</div>
    ${p.description ? `<p class="small">${esc(p.description)}</p>` : ""}
    ${p.proposal_type === "VALUE_ADD_5_10_PERCENT" ? `<div class="kv"><span>Thưởng trên doanh thu tăng thêm</span><b>${pct(p.reward_bps)}</b></div><div class="kv"><span>Mức cơ sở</span><b>${vnd(p.base_income)}/tháng</b></div>` : `<div class="kv"><span>Giá đề xuất</span><b>${vnd(p.proposed_price)}${p.proposal_type === "BUYBACK_DELISTING" ? "/token" : ""}</b></div>`}
    <div class="vote-bar"><div class="bar-agree" data-w="${agree}"></div><div class="bar-disagree" data-w="${dis}"></div><div class="threshold" data-left="${thr}"></div></div>
    <div class="small muted">Đồng ý ${agree}% · Phản đối ${dis}% · Cần &gt; ${thr}% tổng token</div>
    ${p.my_vote ? `<div class="small">Bạn đã biểu quyết: <b>${p.my_vote === "AGREE" ? "Đồng ý" : "Phản đối"}</b></div>` : ""}
    ${canVote ? `<div class="row"><button class="btn sm" data-action="vote" data-id="${esc(p.id)}" data-d="AGREE">Đồng ý</button><button class="btn sm danger" data-action="vote" data-id="${esc(p.id)}" data-d="DISAGREE">Phản đối</button></div>` : ""}
  </div>`;
}

let currentAsset = null;
async function viewAsset(id, tab) {
  const a = await api(`/api/assets/${encodeURIComponent(id)}`);
  currentAsset = a;
  const t = a.type_def;
  const h = a.my_holding;
  const mine = h ? big(h.available_tokens) + big(h.locked_tokens) : 0n;
  const remaining = big(a.total_tokens) - big(a.sold_tokens) - big(a.reserved_tokens);
  const tabs = [
    ["overview", "Tổng quan & Dòng tiền"],
    ["legal", "Pháp lý & Hồ sơ"],
    ["governance", "Quản trị & Đề xuất"],
    ["market", "Thị trường"],
    ["community", "Cộng đồng"],
  ];
  let body = "";
  if (tab === "overview") {
    body = `
      <div class="card"><h3>Giá token</h3><div class="big">${vnd(a.last_price)}</div>
        <div class="small ${big(a.last_price) >= big(a.token_price) ? "up" : "down"}">Mệnh giá gốc ${vnd(a.token_price)} · ${ratio(big(a.last_price) - big(a.token_price), a.token_price)}%</div>
        ${priceChart(a.price_history)}</div>
      <div class="grid">
        <div class="card">
          <div class="kv"><span>Định giá</span><b>${vnd(a.valuation_amount)}</b></div>
          <div class="kv"><span>Tổng số token</span><b>${num(a.total_tokens)}</b></div>
          <div class="kv"><span>Đã bán sơ cấp</span><b>${num(a.sold_tokens)} (${ratio(a.sold_tokens, a.total_tokens)}%)</b></div>
          <div class="kv"><span>Ngưỡng gọi vốn tối thiểu</span><b>${num(a.min_funding_tokens)} token</b></div>
          <div class="kv"><span>${esc(t.incomeLabel)} cam kết</span><b>${vnd(a.monthly_rent_commitment)}/tháng</b></div>
          <div class="kv"><span>Tỷ suất ước tính/năm</span><b class="up">${pct(a.expected_yield_bps)}</b></div>
          ${Number(a.is_sale_leaseback) ? `<div class="kv"><span>Quỹ dự phòng thuê (6 tháng)</span><b>${vnd(a.rent_escrow_balance)}</b></div>` : ""}
          <div class="kv"><span>Số cổ đông</span><b>${esc(a.holder_count)}</b></div>
        </div>
        <div class="card"><h3>Giới thiệu</h3><p>${esc(a.description) || '<span class="muted">—</span>'}</p>
          ${chatButtons(a)}
          ${
            mine > 0n
              ? `<div class="notice info">Bạn đang nắm <b>${num(mine)}</b> token (${ratio(mine, a.total_tokens)}%)${big(h.locked_tokens) > 0n ? ` · ${num(h.locked_tokens)} đang khóa` : ""}.</div>
                 <div class="row"><a class="btn sm ghost" href="#/cert/${esc(a.id)}">Giấy xác nhận sở hữu</a>${a.status === "ACTIVE" ? `<a class="btn sm" href="#/trade/${esc(a.id)}">Mua / Bán</a>` : ""}</div>`
              : ""
          }
        </div>
      </div>
      <div class="card"><h3>Báo cáo thu nhập & cổ tức (P&L)</h3>
        ${
          a.income_reports.length
            ? `<div class="table-wrap"><table><tr><th>Kỳ</th><th class="num">Doanh thu</th><th class="num">Phí QL</th><th class="num">Thưởng VH</th><th class="num">Thuế TNCN</th><th class="num">Thực chi</th></tr>
              ${a.income_reports.map((r) => `<tr><td>${esc(r.period)}</td><td class="num">${num(r.gross_amount)}</td><td class="num">${num(r.platform_fee)}</td><td class="num">${num(r.operator_reward)}</td><td class="num">${num(r.tax_total)}</td><td class="num">${num(r.net_paid)}</td></tr>`).join("")}</table></div>`
            : '<p class="muted small">Chưa có kỳ chia cổ tức.</p>'
        }</div>`;
  } else if (tab === "community") {
    const posts = await api(`/api/posts?asset_id=${encodeURIComponent(a.id)}`);
    body = `<div class="card">${chatButtons(a)}${RULE_NOTICE}</div>
      ${posts.map(postCard).join("") || '<div class="card muted">Chủ tài sản chưa đăng bài giới thiệu.</div>'}`;
  } else if (tab === "legal") {
    body = `
      <div class="card"><h3>Thông tin ${esc(t.label.toLowerCase())}</h3>
        ${t.fields.map((f) => `<div class="kv"><span>${esc(f.label)}</span><b>${esc(a.metadata[f.key] ?? "—")}</b></div>`).join("")}</div>
      <div class="card"><h3>Pháp nhân nắm giữ (SPV) & lưu ký</h3>
        ${
          a.spv
            ? `<div class="kv"><span>Công ty SPV</span><b>${esc(a.spv.company_name)}</b></div>
               <div class="kv"><span>Mã số thuế</span><b>${esc(a.spv.tax_code)}</b></div>
               <div class="kv"><span>Ngân hàng lưu ký</span><b>${esc(a.spv.bank_custodian_name)}</b></div>
               ${a.spv.custody_certificate_url ? `<a class="btn sm ghost" target="_blank" rel="noopener" href="${esc(a.spv.custody_certificate_url)}">Xem chứng thư lưu ký</a>` : ""}`
            : '<p class="muted">Chưa gán SPV (đang thẩm định).</p>'
        }</div>
      <div class="card"><h3>Hồ sơ pháp lý (đã che thông tin nhạy cảm)</h3>
        ${a.documents.map((d) => `<div class="kv"><span>📄 ${esc(d.title)}</span><b>${d.url ? `<a target="_blank" rel="noopener" href="${esc(d.url)}">Xem</a>` : "—"}</b></div>${d.sha256 ? `<div class="mono muted">SHA-256: ${esc(d.sha256)}</div>` : ""}`).join("") || '<p class="muted">Chưa có hồ sơ.</p>'}
        <p class="small muted">Bộ hồ sơ bắt buộc cho loại tài sản này: ${t.requiredDocs.map(esc).join(" · ")}</p></div>`;
  } else if (tab === "governance") {
    const operators = a.proposals.filter((p) => p.proposal_type === "VALUE_ADD_5_10_PERCENT" && p.status === "APPROVED");
    body = `
      <div class="notice info">Quyết định bán toàn bộ/chuộc lại cần <b>&gt; 75%</b> tổng token đồng ý. Chủ cũ nắm &gt; 90% có quyền kéo theo (Drag-Along) nhưng phải bảo vệ mệnh giá gốc cho cổ đông nhỏ khi bán lỗ. Token đã dùng để biểu quyết bị khóa chuyển nhượng tới khi kết thúc biểu quyết.</div>
      <div class="card"><h3>Cổ đông đang vận hành nâng giá trị</h3>
        ${operators.map((p) => `<div class="kv"><span>${esc(p.proposer_name)} – ${esc(p.title)}</span><b>${pct(p.reward_bps)}</b></div>`).join("") || '<p class="muted small">Chưa có.</p>'}</div>
      ${a.proposals.map((p) => voteBlock(p, a)).join("") || '<div class="card muted">Chưa có đề xuất.</div>'}
      ${
        mine > 0n && a.status === "ACTIVE"
          ? `<div class="card"><h3>Tạo đề xuất mới</h3><form data-form="proposal">
              <div class="field"><label>Loại đề xuất</label><select name="proposal_type">
                <option value="VALUE_ADD_5_10_PERCENT">${PROPOSAL.VALUE_ADD_5_10_PERCENT}</option>
                <option value="FULL_EXIT_SALE">${PROPOSAL.FULL_EXIT_SALE}</option>
                ${a.owner_id === state.me?.id ? `<option value="BUYBACK_DELISTING">${PROPOSAL.BUYBACK_DELISTING}</option>` : ""}
              </select></div>
              <div class="field"><label>Tiêu đề</label><input name="title" required maxlength="200" /></div>
              <div class="field"><label>Mô tả kế hoạch</label><textarea name="description" maxlength="5000"></textarea></div>
              <div class="field"><label>Tỷ lệ thưởng (%) – chỉ cho đề xuất nâng giá trị, 5–10</label><input name="reward_pct" type="number" min="5" max="10" step="0.5" value="8" /></div>
              <div class="field"><label>Giá đề xuất (VND – tổng giá bán, hoặc giá/token với chuộc lại)</label><input name="proposed_price" type="number" min="1" step="1" /></div>
              <div class="field"><label>Số ngày biểu quyết</label><input name="voting_days" type="number" min="1" max="60" value="14" /></div>
              <button class="btn">Gửi đề xuất</button></form></div>`
          : ""
      }`;
  } else if (tab === "market") {
    const m = a.market;
    body = m
      ? `<div class="card"><h3>Thông tin giao dịch hôm nay</h3>
          <div class="kv"><span>Giá khớp gần nhất</span><b class="${pcls(m.last, m)}">${num(m.last)}</b></div>
          <div class="kv"><span>Tham chiếu / Trần / Sàn</span><b><span class="c-ref">${num(m.ref)}</span> / <span class="c-ceil">${num(m.ceiling)}</span> / <span class="c-floor">${num(m.floor)}</span></b></div>
          <div class="kv"><span>Cao / Thấp</span><b>${m.high ? num(m.high) : "—"} / ${m.low ? num(m.low) : "—"}</b></div>
          <div class="kv"><span>Khối lượng / Giá trị</span><b>${num(m.volume)} / ${vnd(m.value)}</b></div>
          <div class="kv"><span>Vốn hóa</span><b>${vnd(m.market_cap)}</b></div>
          <a class="btn gold block" href="#/trade/${esc(a.id)}">Mở màn hình giao dịch</a></div>`
      : `<div class="card notice">Tài sản chỉ được giao dịch trên sàn sau khi hoàn tất gọi vốn và sang tên SPV.</div>`;
  }

  let buybar = "";
  if (a.status === "FUNDING") {
    buybar = `<div class="buybar"><div><div class="small muted">Giá suất</div><div class="price">${vnd(a.token_price)}</div><div class="small muted">Còn ${num(remaining)} token</div></div>
      <button class="btn gold" data-action="buy-primary" ${remaining > 0n ? "" : "disabled"}>Mua suất đầu tư</button></div>`;
  } else if (a.status === "ACTIVE") {
    buybar = `<div class="buybar"><div><div class="small muted">Giá gần nhất</div><div class="price">${vnd(a.last_price)}</div></div>
      <a class="btn gold" href="#/trade/${esc(a.id)}">⚡ Giao dịch</a></div>`;
  }
  if (buybar) document.body.classList.add("has-buybar");

  render(`
    <div class="card asset-card"><div class="cover t-${esc(a.asset_type)}"><span class="emoji">${esc(t.icon)}</span><div class="row"><span class="code">${esc(a.asset_code)}</span>${pill(a.status)}</div></div>
      <div class="asset-body"><div class="small muted">${esc(t.label)} · 📍 ${esc(a.geo_label || a.location)} · Chủ tài sản: ${esc(a.owner_name)}</div><h1>${esc(a.title)}</h1>
      <div class="tags">${a.tags.map((x) => `<span class="tag">${esc(x)}</span>`).join("")}${Number(a.is_sale_leaseback) ? '<span class="tag">Bán & Thuê lại</span>' : ""}</div></div></div>
    ${a.status === "HALTED_PLANNING" ? `<div class="notice critical"><b>TẠM NGỪNG GIAO DỊCH:</b> ${esc(t.haltLabel)}. Mọi giao dịch thứ cấp bị khóa. ${a.halt_notice_url ? `<a target="_blank" rel="noopener" href="${esc(a.halt_notice_url)}">Xem văn bản chính thức</a>` : ""}</div>` : ""}
    <div class="tabs">${tabs.map(([k, l]) => `<a class="tab ${tab === k ? "active" : ""}" href="#/asset/${esc(a.id)}/${k}">${l}</a>`).join("")}</div>
    ${body}${buybar}`);
}

function qtyModal({ title, max, price, action, extra = "", wallet = false }) {
  openModal(`<h2>${esc(title)}</h2>
    <form data-form="${action}">${extra}
      <div class="field"><label>Số lượng token (tối đa ${num(max)})</label><input name="qty" type="number" min="1" max="${esc(max)}" step="1" value="${big(max) < 100n ? esc(max) : "100"}" required data-price="${esc(price)}" /></div>
      <div class="kv"><span>Đơn giá</span><b>${vnd(price)}</b></div>
      <div class="kv"><span>Thành tiền</span><b id="qty-total">—</b></div>
      ${wallet ? '<div class="field"><label class="checkbox"><input type="checkbox" name="from_wallet" /> Thanh toán ngay bằng số dư ví</label></div>' : ""}
      <p class="small muted">Sau khi xác nhận, hệ thống cấp mã VietQR định danh. Tiền chuyển thẳng vào tài khoản phong tỏa tại ngân hàng đối tác — nền tảng không giữ tiền hộ.</p>
      <div class="row"><button class="btn gold">Xác nhận & lấy mã QR</button><button type="button" class="btn ghost" data-action="close">Hủy</button></div>
    </form>`);
  const input = $modal.querySelector('input[name="qty"]');
  const upd = () => {
    document.getElementById("qty-total").textContent = /^\d+$/.test(input.value) ? vnd(big(input.value) * big(price)) : "—";
  };
  input.addEventListener("input", upd);
  upd();
}

// ---------- Thanh toán ----------
async function viewPay(txId) {
  if (!state.me) return needLogin();
  const draw = async () => {
    const o = await api(`/api/orders/${encodeURIComponent(txId)}`);
    const p = o.payment;
    render(`<div class="card">
      <h1>${o.status === "COMPLETED" ? "✅ Thanh toán thành công" : o.status === "PENDING" ? "Quét mã để thanh toán" : `Đơn ${esc(TXST[o.status] || o.status)}`}</h1>
      <div class="small muted">${esc(TX[o.type])}${o.asset ? ` · ${esc(o.asset.asset_code)} – ${esc(o.asset.title)}` : " vào ví giao dịch"}</div>
      ${o.asset ? `<div class="kv"><span>Số token</span><b>${num(o.token_amount)}</b></div>` : ""}
      <div class="kv"><span>Số tiền</span><b>${vnd(o.fiat_amount)}</b></div>
      ${
        p
          ? `<img class="qr" alt="Mã VietQR" src="${esc(p.qr_url)}" />
             <div class="kv"><span>Ngân hàng (BIN)</span><b>${esc(p.bank_id)}</b></div>
             <div class="kv"><span>Số tài khoản phong tỏa</span><b>${esc(p.account_no)}</b></div>
             <div class="kv"><span>Chủ tài khoản</span><b>${esc(p.account_name)}</b></div>
             <div class="kv"><span>Nội dung chuyển khoản</span><b class="mono">${esc(p.reference_code)}</b></div>
             <div class="kv"><span>Hết hạn giữ chỗ</span><b>${esc(date(p.expires_at))}</b></div>
             <div class="notice">Ghi <b>chính xác</b> nội dung chuyển khoản và số tiền. Hệ thống tự động xác nhận khi ngân hàng báo có.</div>
             <div class="row">
               ${state.meta.allow_bank_simulator ? `<button class="btn" data-action="simulate" data-id="${esc(o.id)}">🧪 Mô phỏng ngân hàng báo có (demo)</button>` : ""}
               <button class="btn ghost" data-action="cancel-order" data-id="${esc(o.id)}">Hủy đơn</button></div>`
          : `<p>${o.status === "COMPLETED" && o.type === "DEPOSIT" ? "Tiền đã được cộng vào ví, bạn có thể đặt lệnh ngay." : ""}${o.status === "COMPLETED" && o.type !== "DEPOSIT" ? (o.type === "BUY_PRIMARY" ? "Token đã ghi nhận vào danh mục ở trạng thái <b>chờ hoàn tất gọi vốn</b>; sẽ mở khóa khi tài sản sang tên SPV." : "Token đã chuyển vào danh mục của bạn.") : ""}</p>`
      }
      <div class="row">${o.asset ? `<a class="btn ghost" href="#/asset/${esc(o.asset.id)}">Về tài sản</a>` : '<a class="btn ghost" href="#/board">Bảng giá</a>'}<a class="btn ghost" href="#/portfolio">Tài sản của tôi</a></div></div>`);
    const qr = $app.querySelector("img.qr");
    qr?.addEventListener("error", () => {
      qr.replaceWith(Object.assign(document.createElement("div"), {
        className: "notice",
        textContent: "Không tải được ảnh VietQR — vui lòng chuyển khoản thủ công theo thông tin bên dưới.",
      }));
    });
    if (o.status !== "PENDING") clearInterval(state.poll);
  };
  await draw();
  state.poll = setInterval(() => draw().catch(() => {}), 4000);
}

// ---------- Danh mục ----------
async function viewPortfolio() {
  if (!state.me) return needLogin();
  const p = await api("/api/portfolio");
  const w = p.wallet;
  const pnl = big(p.securities_value) - big(p.cost_total);
  render(`
    <div class="card nav-card">
      <div class="small muted">Tổng tài sản ròng (NAV)</div><div class="big">${vnd(p.net_worth)}</div>
      <div class="grid two-col small">
        <div><div class="muted">Tiền khả dụng</div><b>${vnd(w.available)}</b></div>
        <div><div class="muted">Tiền chờ khớp (phong tỏa)</div><b>${vnd(w.locked)}</b></div>
        <div><div class="muted">Giá trị token</div><b>${vnd(p.securities_value)}</b></div>
        <div><div class="muted">Lãi/lỗ tạm tính</div><b class="${pnl >= 0n ? "up" : "down"}">${pnl >= 0n ? "+" : ""}${vnd(pnl)}</b></div>
      </div>
      <div class="small">Cổ tức đã nhận (sau thuế): <b class="up">${vnd(p.dividends_total)}</b></div>
      <div class="row"><button class="btn gold" data-action="deposit">＋ Nạp tiền</button><button class="btn ghost" data-action="withdraw" data-max="${esc(w.available)}">Rút tiền</button><a class="btn ghost" href="#/trade">⚡ Giao dịch</a></div>
    </div>
    <h2>Danh mục token</h2>
    ${
      p.holdings
        .map((h) => {
          const qty = big(h.available_tokens) + big(h.locked_tokens);
          const pl = big(h.market_value) - big(h.cost_basis);
          const plPct = big(h.cost_basis) > 0n ? ratio(pl, h.cost_basis) : 0;
          return `<div class="card holding"><div class="row between"><a href="#/asset/${esc(h.asset_id)}"><b>${esc(h.asset_code)}</b></a>${pill(h.status)}</div>
            <div class="small muted">${esc(h.title)}</div>
            <div class="grid two-col small">
              <div><div class="muted">Khối lượng</div><b>${num(qty)}</b>${big(h.locked_tokens) > 0n ? `<div class="muted">khóa ${num(h.locked_tokens)}</div>` : ""}</div>
              <div><div class="muted">Giá vốn / Giá TT</div><b>${num(h.avg_buy_price)} / ${num(h.last_price)}</b></div>
              <div><div class="muted">Giá trị</div><b>${vnd(h.market_value)}</b></div>
              <div><div class="muted">Lãi/lỗ</div><b class="${pl >= 0n ? "up" : "down"}">${pl >= 0n ? "+" : ""}${num(pl)} (${plPct}%)</b></div>
            </div>
            <div class="row"><a class="btn sm ghost" href="#/cert/${esc(h.asset_id)}">📄 Giấy xác nhận</a>
            ${h.status === "ACTIVE" ? `<a class="btn sm" href="#/trade/${esc(h.asset_id)}">Mua / Bán</a>` : ""}</div></div>`;
        })
        .join("") || '<div class="card muted">Bạn chưa sở hữu token nào. <a href="#/board">Xem bảng giá</a> hoặc <a href="#/market">tham gia gọi vốn</a>.</div>'
    }
    <h2>Lịch sử tiền & cổ tức</h2>
    <div class="card table-wrap"><table><tr><th>Thời gian</th><th>Loại</th><th>TS</th><th class="num">Token</th><th class="num">Số tiền</th><th>Trạng thái</th></tr>
      ${p.transactions.map((t) => `<tr><td class="small">${esc(date(t.created_at))}</td><td>${esc(TX[t.type] || t.type)}${t.tax_amount !== "0" ? `<div class="small muted">Thuế ${num(t.tax_amount)}</div>` : ""}</td><td>${esc(t.asset_code || "Ví")}</td><td class="num">${t.token_amount !== "0" ? num(t.token_amount) : ""}</td><td class="num">${num(t.net_amount)}</td><td>${t.status === "PENDING" ? `<a href="#/pay/${esc(t.id)}">${esc(TXST[t.status])}</a>` : esc(TXST[t.status] || t.status)}</td></tr>`).join("") || '<tr><td colspan="6" class="muted">Chưa có giao dịch.</td></tr>'}
    </table></div>`);
}

// ---------- BẢNG GIÁ ----------
const WATCH_KEY = "tvn_watchlist";
const watchlist = () => new Set(JSON.parse(localStorage.getItem(WATCH_KEY) || "[]"));
function toggleWatch(id) {
  const w = watchlist();
  w.has(id) ? w.delete(id) : w.add(id);
  localStorage.setItem(WATCH_KEY, JSON.stringify([...w]));
}
// Màu giá theo quy ước bảng điện: trần tím, sàn xanh lam, tham chiếu vàng, tăng xanh, giảm đỏ
function pcls(price, m) {
  if (price === null || price === undefined) return "";
  const p = big(price);
  if (p >= big(m.ceiling)) return "c-ceil";
  if (p <= big(m.floor)) return "c-floor";
  if (p === big(m.ref)) return "c-ref";
  return p > big(m.ref) ? "up" : "down";
}
const chg = (m) => `${big(m.change) > 0n ? "+" : ""}${num(m.change)}`;
const chgPct = (m) => `${big(m.change_bps) > 0n ? "+" : ""}${(Number(m.change_bps) / 100).toFixed(2)}%`;

let boardPrev = new Map();
async function viewBoard(qs) {
  const filter = qs.get("f") || "all";
  const full = localStorage.getItem("tvn_board_full") === "1";
  const load = async () => {
    const rows = await api("/api/market/board");
    const w = watchlist();
    const list = rows.filter((r) => (filter === "all" ? true : filter === "watch" ? w.has(r.id) : r.asset_type === filter));
    const up = rows.filter((r) => big(r.change) > 0n).length;
    const down = rows.filter((r) => big(r.change) < 0n).length;
    const value = rows.reduce((s, r) => s + big(r.value), 0n);
    document.getElementById("board-stats").innerHTML = `
      <div><div class="muted small">Giá trị khớp hôm nay</div><b>${vnd(value)}</b></div>
      <div><div class="muted small">Tăng / Đứng / Giảm</div><b><span class="up">${up}</span> / <span class="c-ref">${rows.length - up - down}</span> / <span class="down">${down}</span></b></div>`;
    const lv = (arr, i, m) => (arr[i] ? `<td class="num ${pcls(arr[i].price, m)}">${num(arr[i].price)}</td><td class="num ${pcls(arr[i].price, m)}">${num(arr[i].qty)}</td>` : "<td></td><td></td>");
    const star = (r) => `<button class="star ${w.has(r.id) ? "on" : ""}" data-action="watch" data-id="${esc(r.id)}" aria-label="Theo dõi">★</button>`;
    const flash = (r) => {
      const prev = boardPrev.get(r.id);
      boardPrev.set(r.id, r.last);
      if (prev === undefined || prev === r.last) return "";
      return big(r.last) > big(prev) ? "flash-up" : "flash-down";
    };
    const body = list
      .map((r) => {
        const f = flash(r);
        const icon = state.meta.asset_types[r.asset_type]?.icon || "";
        if (!full) {
          return `<tr data-href="#/trade/${esc(r.id)}">
            <td>${star(r)}</td><td><b>${icon} ${esc(r.asset_code)}</b>${r.status === "HALTED_PLANNING" ? ' <span class="pill st-HALTED_PLANNING">Ngừng GD</span>' : ""}<div class="small muted">KL ${num(r.volume)}</div></td>
            <td class="num ${pcls(r.last, r)} ${f}"><b>${num(r.last)}</b></td>
            <td class="num"><span class="chgbox ${pcls(r.last, r)}">${chgPct(r)}</span></td></tr>`;
        }
        return `<tr data-href="#/trade/${esc(r.id)}"><td>${star(r)}</td><td><b>${esc(r.asset_code)}</b></td>
          <td class="num c-ceil">${num(r.ceiling)}</td><td class="num c-floor">${num(r.floor)}</td><td class="num c-ref">${num(r.ref)}</td>
          ${lv(r.bids, 2, r)}${lv(r.bids, 1, r)}${lv(r.bids, 0, r)}
          <td class="num ${pcls(r.last, r)} ${f}"><b>${num(r.last)}</b></td><td class="num ${pcls(r.last, r)}">${num(r.last_qty)}</td><td class="num ${pcls(r.last, r)}">${chg(r)}</td><td class="num ${pcls(r.last, r)}">${chgPct(r)}</td>
          ${lv(r.asks, 0, r)}${lv(r.asks, 1, r)}${lv(r.asks, 2, r)}
          <td class="num">${num(r.volume)}</td><td class="num ${pcls(r.high, r)}">${r.high ? num(r.high) : ""}</td><td class="num ${pcls(r.low, r)}">${r.low ? num(r.low) : ""}</td></tr>`;
      })
      .join("");
    const head = full
      ? `<tr><th></th><th>Mã</th><th class="num">Trần</th><th class="num">Sàn</th><th class="num">TC</th>
          <th class="num">Giá 3</th><th class="num">KL 3</th><th class="num">Giá 2</th><th class="num">KL 2</th><th class="num">Giá 1</th><th class="num">KL 1</th>
          <th class="num">Khớp</th><th class="num">KL</th><th class="num">+/-</th><th class="num">%</th>
          <th class="num">Giá 1</th><th class="num">KL 1</th><th class="num">Giá 2</th><th class="num">KL 2</th><th class="num">Giá 3</th><th class="num">KL 3</th>
          <th class="num">Tổng KL</th><th class="num">Cao</th><th class="num">Thấp</th></tr>`
      : `<tr><th></th><th>Mã / KL</th><th class="num">Giá</th><th class="num">+/- %</th></tr>`;
    document.getElementById("board").innerHTML = `<table class="board ${full ? "full" : ""}">${head}${body || `<tr><td colspan="24" class="muted">${filter === "watch" ? "Chưa có mã theo dõi — bấm ★ để thêm." : "Chưa có mã giao dịch."}</td></tr>`}</table>`;
  };
  const types = Object.entries(state.meta.asset_types);
  render(`
    <div class="card board-head"><div class="row between"><h1>Bảng giá</h1><button class="btn sm ghost" data-action="board-mode">${full ? "Chế độ gọn" : "Chế độ đầy đủ"}</button></div>
      <div class="grid two-col" id="board-stats"></div>
      <div class="small muted">Giá cập nhật theo thời gian thực. Biên độ ±${pct(state.meta.fees.band_bps)} quanh giá tham chiếu, bước giá ${num(state.meta.fees.tick_size)}đ.</div></div>
    <div class="chips">
      <a class="chip ${filter === "all" ? "active" : ""}" href="#/board">Tất cả</a>
      <a class="chip ${filter === "watch" ? "active" : ""}" href="#/board?f=watch">★ Theo dõi</a>
      ${types.map(([k, t]) => `<a class="chip ${filter === k ? "active" : ""}" href="#/board?f=${k}">${t.icon} ${esc(t.label)}</a>`).join("")}
    </div>
    <div class="card table-wrap flush" id="board"></div>
    <div class="legend small"><span class="c-ceil">■ Trần</span><span class="c-floor">■ Sàn</span><span class="c-ref">■ Tham chiếu</span><span class="up">■ Tăng</span><span class="down">■ Giảm</span></div>`);
  await load();
  state.onMarket = () => load().catch(() => {});
}

// ---------- MÀN HÌNH GIAO DỊCH ----------
const ts = { side: "BUY", type: "LIMIT", interval: "1h", tab: "open" };

function candleChart(cs) {
  if (cs.length < 2) return '<p class="muted small chart-empty">Chưa đủ dữ liệu khớp lệnh trong khung thời gian này.</p>';
  const W = 600;
  const H = 260;
  const VH = 50;
  const n = cs.length;
  const hi = Math.max(...cs.map((c) => c.h));
  const lo = Math.min(...cs.map((c) => c.l));
  const pad = (hi - lo) * 0.08 || hi * 0.01;
  const top = hi + pad;
  const bot = lo - pad;
  const y = (p) => ((top - p) / (top - bot)) * (H - VH - 10) + 5;
  const step = W / n;
  const bw = Math.max(1.5, step * 0.65);
  const vmax = Math.max(...cs.map((c) => c.v)) || 1;
  let out = "";
  cs.forEach((c, i) => {
    const x = i * step + step / 2;
    const upC = c.c >= c.o;
    const cls = upC ? "cu" : "cd";
    out += `<line class="${cls}" x1="${x}" x2="${x}" y1="${y(c.h)}" y2="${y(c.l)}"/>`;
    const y1 = y(Math.max(c.o, c.c));
    const hgt = Math.max(1, Math.abs(y(c.o) - y(c.c)));
    out += `<rect class="${cls}" x="${x - bw / 2}" y="${y1}" width="${bw}" height="${hgt}"/>`;
    const vh = (c.v / vmax) * (VH - 6);
    out += `<rect class="${cls} vol" x="${x - bw / 2}" y="${H - vh}" width="${bw}" height="${vh}"/>`;
  });
  // Đường trung bình động MA(7)
  const ma = cs.map((_c, i) => (i < 6 ? null : cs.slice(i - 6, i + 1).reduce((s, c) => s + c.c, 0) / 7));
  const pts = ma.map((v, i) => (v === null ? null : `${(i * step + step / 2).toFixed(1)},${y(v).toFixed(1)}`)).filter(Boolean);
  if (pts.length > 1) out += `<polyline class="ma" points="${pts.join(" ")}"/>`;
  const last = cs.at(-1);
  out += `<line class="lastline" x1="0" x2="${W}" y1="${y(last.c)}" y2="${y(last.c)}"/>`;
  return `<div class="chart-wrap"><svg class="candles" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Biểu đồ nến">${out}</svg>
    <div class="axis-r"><span>${num(Math.round(top))}</span><span>${num(Math.round((top + bot) / 2))}</span><span>${num(Math.round(bot))}</span></div></div>
    <div class="small muted ohlc">O <b>${num(last.o)}</b> H <b>${num(last.h)}</b> L <b>${num(last.l)}</b> C <b>${num(last.c)}</b> · KL ${num(last.v)} · <span class="ma-legend">— MA(7)</span></div>`;
}

function bookHtml(d, m) {
  const max = Math.max(1, ...d.asks.map((x) => Number(x.qty)), ...d.bids.map((x) => Number(x.qty)));
  const row = (l, side) =>
    `<div class="book-row ${side}" data-action="pick-price" data-price="${esc(l.price)}"><div class="depth" data-w="${(Number(l.qty) / max) * 100}"></div>
      <span class="${pcls(l.price, m)}">${num(l.price)}</span><span>${num(l.qty)}</span></div>`;
  const asks = d.asks.slice(0, 8).reverse().map((l) => row(l, "ask")).join("");
  const bids = d.bids.slice(0, 8).map((l) => row(l, "bid")).join("");
  return `<div class="book-head small muted"><span>Giá</span><span>KL</span></div>
    <div class="book-side">${asks || '<div class="small muted center">Chưa có lệnh bán</div>'}</div>
    <div class="book-mid ${pcls(m.last, m)}">${num(m.last)} <span class="small">${chgPct(m)}</span></div>
    <div class="book-side">${bids || '<div class="small muted center">Chưa có lệnh mua</div>'}</div>`;
}

async function viewTrade(id) {
  const board = await api("/api/market/board");
  if (!board.length) return render('<div class="card">Chưa có tài sản nào đang giao dịch.</div>');
  const sel = board.find((b) => b.id === id || b.asset_code === id) || board[0];
  if (!id) history.replaceState(null, "", `#/trade/${sel.id}`);
  const assetId = sel.id;
  const fee = Number(state.meta.fees.trade_fee_bps) / 10000;
  const tax = Number(state.meta.fees.sell_tax_bps) / 10000;
  let m = sel;
  let bal = null;

  render(`
    <div class="card t-head" id="t-head"></div>
    <div class="t-grid">
      <div class="card t-chart">
        <div class="row between"><div class="seg" id="t-int">${["15m", "1h", "4h", "1d"].map((i) => `<button class="${ts.interval === i ? "on" : ""}" data-action="interval" data-i="${i}">${i === "1d" ? "1D" : i}</button>`).join("")}</div>
        <a class="small" href="#/asset/${esc(assetId)}">Hồ sơ tài sản →</a></div>
        <div id="t-chart"></div>
      </div>
      <div class="card t-book"><div id="t-book"></div></div>
      <div class="card t-form">
        <div class="seg sides"><button data-action="side" data-s="BUY" class="${ts.side === "BUY" ? "on buy" : ""}">Mua</button><button data-action="side" data-s="SELL" class="${ts.side === "SELL" ? "on sell" : ""}">Bán</button></div>
        <div class="seg types">${[["LIMIT", "LO"], ["MARKET", "MP"], ["STOP_LIMIT", "Dừng"]].map(([k, l]) => `<button data-action="otype" data-t="${k}" class="${ts.type === k ? "on" : ""}">${l}</button>`).join("")}</div>
        <form data-form="order" id="order-form" autocomplete="off">
          <div class="field ${ts.type === "STOP_LIMIT" ? "" : "hidden"}"><label>Giá kích hoạt</label><input name="stop_price" inputmode="numeric" /></div>
          <div class="field ${ts.type === "MARKET" ? "hidden" : ""}"><label>Giá đặt</label>
            <div class="stepper"><button type="button" data-action="step" data-d="-1">−</button><input name="price" inputmode="numeric" value="${esc(sel.last)}" /><button type="button" data-action="step" data-d="1">+</button></div></div>
          ${ts.type === "MARKET" ? '<p class="small muted">Lệnh thị trường khớp ngay với giá tốt nhất trên sổ lệnh, phần chưa khớp tự hủy.</p>' : ""}
          <div class="field"><label>Khối lượng</label><input name="qty" inputmode="numeric" placeholder="0" /></div>
          <div class="seg pcts">${[25, 50, 75, 100].map((x) => `<button type="button" data-action="pct" data-p="${x}">${x}%</button>`).join("")}</div>
          <div class="small" id="t-sum"></div>
          ${state.me ? `<button class="btn block ${ts.side === "BUY" ? "buy" : "sell"}">${ts.side === "BUY" ? "Đặt MUA" : "Đặt BÁN"} ${esc(sel.asset_code)}</button>` : '<a class="btn block" href="#/account">Đăng nhập để giao dịch</a>'}
        </form>
      </div>
      <div class="card t-trades"><h3>Khớp lệnh gần đây</h3><div id="t-trades"></div></div>
    </div>
    <div class="card">
      <div class="tabs">${[["open", "Lệnh chờ"], ["history", "Lịch sử lệnh"], ["fills", "Khớp của tôi"], ["alerts", "Cảnh báo giá"]].map(([k, l]) => `<button class="tab ${ts.tab === k ? "active" : ""}" data-action="otab" data-k="${k}">${l}</button>`).join("")}</div>
      <div id="t-orders"></div>
    </div>`);

  const form = document.getElementById("order-form");
  const sumEl = document.getElementById("t-sum");
  const updateSum = () => {
    const q = Number(form.qty.value) || 0;
    const p = ts.type === "MARKET" ? Number(ts.side === "BUY" ? m.ceiling : m.last) : Number(form.price.value) || 0;
    const val = q * p;
    const f = Math.floor(val * fee);
    const t = ts.side === "SELL" ? Math.floor(val * tax) : 0;
    const avail = bal ? (ts.side === "BUY" ? `${vnd(bal.cash.available)}` : `${num(bal.holding.available_tokens)} token`) : "—";
    sumEl.innerHTML = `<div class="kv"><span>Khả dụng</span><b>${avail}</b></div>
      <div class="kv"><span>Giá trị${ts.type === "MARKET" ? " (ước tính)" : ""}</span><b>${vnd(Math.round(val))}</b></div>
      <div class="kv"><span>Phí ${pct(state.meta.fees.trade_fee_bps)}${ts.side === "SELL" ? ` + thuế ${pct(state.meta.fees.sell_tax_bps)}` : ""}</span><b>${vnd(f + t)}</b></div>
      <div class="kv"><span>${ts.side === "BUY" ? "Tổng thanh toán" : "Thực nhận"}</span><b>${vnd(ts.side === "BUY" ? val + f : val - f - t)}</b></div>`;
  };
  form.addEventListener("input", updateSum);
  ts.form = { form, updateSum, assetId, get m() { return m; }, get bal() { return bal; } };

  const loadHead = async () => {
    m = await api(`/api/market/${assetId}/summary`);
    const t = state.meta.asset_types[sel.asset_type];
    document.getElementById("t-head").innerHTML = `
      <div class="row between"><select id="t-select" aria-label="Chọn mã">${board.map((b) => `<option value="${esc(b.id)}" ${b.id === assetId ? "selected" : ""}>${esc(b.asset_code)} – ${esc(b.title.slice(0, 40))}</option>`).join("")}</select>
        <button class="star ${watchlist().has(assetId) ? "on" : ""}" data-action="watch" data-id="${esc(assetId)}">★</button></div>
      <div class="row t-price"><span class="big ${pcls(m.last, m)}">${num(m.last)}</span><span class="chgbox ${pcls(m.last, m)}">${chg(m)} (${chgPct(m)})</span>${sel.status === "HALTED_PLANNING" ? pill("HALTED_PLANNING") : ""}</div>
      <div class="t-stats small">
        <div><span class="muted">TC</span> <b class="c-ref">${num(m.ref)}</b></div><div><span class="muted">Trần</span> <b class="c-ceil">${num(m.ceiling)}</b></div><div><span class="muted">Sàn</span> <b class="c-floor">${num(m.floor)}</b></div>
        <div><span class="muted">Cao</span> <b>${m.high ? num(m.high) : "—"}</b></div><div><span class="muted">Thấp</span> <b>${m.low ? num(m.low) : "—"}</b></div><div><span class="muted">KL</span> <b>${num(m.volume)}</b></div>
        <div><span class="muted">GT</span> <b>${num(m.value)}</b></div><div><span class="muted">KL 24h</span> <b>${num(m.volume_24h)}</b></div><div><span class="muted">${esc(t?.icon || "")}</span> <b>${esc(t?.label || "")}</b></div>
      </div>`;
    document.getElementById("t-select").addEventListener("change", (e) => {
      location.hash = `#/trade/${e.target.value}`;
    });
  };
  const loadChart = async () => {
    document.getElementById("t-chart").innerHTML = candleChart(await api(`/api/market/${assetId}/candles?interval=${ts.interval}&limit=120`));
  };
  const loadBook = async () => {
    const el = document.getElementById("t-book");
    el.innerHTML = bookHtml(await api(`/api/market/${assetId}/depth`), m);
    applyDynamic(el);
  };
  const loadTrades = async () => {
    const tr = await api(`/api/market/${assetId}/trades?limit=30`);
    document.getElementById("t-trades").innerHTML = `<div class="trades-list small"><div class="muted"><span>Giờ</span><span>Giá</span><span>KL</span></div>${tr
      .map((x) => `<div><span class="muted">${esc(date(x.created_at).split(" ")[0])}</span><span class="${x.taker_side === "BUY" ? "up" : "down"}">${num(x.price)}</span><span>${num(x.quantity)}</span></div>`)
      .join("")}</div>`;
  };
  const loadMine = async () => {
    const el = document.getElementById("t-orders");
    if (!state.me) {
      el.innerHTML = '<p class="muted small">Đăng nhập để xem lệnh của bạn.</p>';
      return;
    }
    bal = await api(`/api/exchange/balance?asset_id=${assetId}`);
    updateSum();
    const OT = { LIMIT: "LO", MARKET: "MP", STOP_LIMIT: "Dừng" };
    const OS = { OPEN: "Chờ khớp", PARTIAL: "Khớp 1 phần", PENDING_TRIGGER: "Chờ kích hoạt", FILLED: "Đã khớp", CANCELLED: "Đã hủy" };
    if (ts.tab === "open" || ts.tab === "history") {
      const list = await api(`/api/exchange/orders?status=${ts.tab}`);
      el.innerHTML = `<div class="table-wrap"><table><tr><th>Mã</th><th>Lệnh</th><th class="num">Giá</th><th class="num">KL khớp/đặt</th><th>Trạng thái</th><th></th></tr>
        ${list.map((o) => `<tr><td>${esc(o.asset_code)}</td><td class="${o.side === "BUY" ? "up" : "down"}">${o.side === "BUY" ? "Mua" : "Bán"} ${OT[o.type]}</td>
          <td class="num">${o.price ? num(o.price) : "MP"}${o.stop_price ? `<div class="small muted">KH ${num(o.stop_price)}</div>` : ""}</td><td class="num">${num(o.filled_quantity)}/${num(o.quantity)}</td>
          <td class="small">${esc(OS[o.status])}${o.cancel_reason && o.cancel_reason !== "USER" ? `<div class="muted">${esc(o.cancel_reason)}</div>` : ""}</td>
          <td class="num">${ts.tab === "open" ? `<button class="btn sm ghost" data-action="cancel-xorder" data-id="${esc(o.id)}">Hủy</button>` : ""}</td></tr>`).join("") || '<tr><td colspan="6" class="muted">Không có lệnh.</td></tr>'}</table></div>`;
    } else if (ts.tab === "fills") {
      const list = await api("/api/exchange/my-trades");
      el.innerHTML = `<div class="table-wrap"><table><tr><th>Thời gian</th><th>Mã</th><th>Chiều</th><th class="num">Giá</th><th class="num">KL</th><th class="num">Phí+thuế</th></tr>
        ${list.map((t) => `<tr><td class="small">${esc(date(t.created_at))}</td><td>${esc(t.asset_code)}</td><td class="${t.side === "BUY" ? "up" : "down"}">${t.side === "BUY" ? "Mua" : "Bán"}</td><td class="num">${num(t.price)}</td><td class="num">${num(t.quantity)}</td><td class="num">${num(big(t.fee) + big(t.tax))}</td></tr>`).join("") || '<tr><td colspan="6" class="muted">Chưa có giao dịch khớp.</td></tr>'}</table></div>`;
    } else {
      const list = await api("/api/alerts");
      el.innerHTML = `<form data-form="alert" class="row alert-form"><select name="direction"><option value="ABOVE">Giá ≥</option><option value="BELOW">Giá ≤</option></select>
          <input name="price" inputmode="numeric" placeholder="Mức giá" required /><button class="btn sm">Tạo cảnh báo ${esc(sel.asset_code)}</button></form>
        <table><tr><th>Mã</th><th>Điều kiện</th><th>Trạng thái</th><th></th></tr>
        ${list.map((a) => `<tr><td>${esc(a.asset_code)}</td><td>${a.direction === "ABOVE" ? "≥" : "≤"} ${num(a.price)}</td><td class="small">${Number(a.active) ? "Đang theo dõi" : `Đã báo ${esc(date(a.triggered_at))}`}</td><td class="num"><button class="btn sm ghost" data-action="del-alert" data-id="${esc(a.id)}">Xóa</button></td></tr>`).join("") || '<tr><td colspan="4" class="muted">Chưa có cảnh báo.</td></tr>'}</table>`;
    }
  };
  ts.reloadMine = loadMine;
  ts.reloadChart = loadChart;
  await loadHead();
  await Promise.all([loadChart(), loadBook(), loadTrades(), loadMine()]);
  updateSum();
  state.onMarket = (ids) => {
    if (!ids.includes(assetId)) return;
    loadHead()
      .then(() => Promise.all([loadBook(), loadTrades(), loadChart(), loadMine()]))
      .catch(() => {});
  };
}

async function viewCert(assetId) {
  if (!state.me) return needLogin();
  const c = await api(`/api/certificates/${encodeURIComponent(assetId)}`);
  render(`<div class="card cert">
    <h1>GIẤY XÁC NHẬN SỞ HỮU PHẦN VỐN GÓP / TOKEN</h1>
    <p class="muted small">Số: <span class="mono">${esc(c.certificate_no)}</span> · Lập lúc ${esc(date(c.issued_at))}</p>
    <div class="kv"><span>Người sở hữu</span><b>${esc(c.holder.full_name)}</b></div>
    <div class="kv"><span>CCCD</span><b>${esc(c.holder.cccd_masked || "—")}</b></div>
    <div class="kv"><span>Tài sản</span><b>${esc(c.asset.code)} – ${esc(c.asset.title)}</b></div>
    <div class="kv"><span>Loại tài sản</span><b>${esc(c.asset.type)}</b></div>
    ${c.spv ? `<div class="kv"><span>Pháp nhân nắm giữ (SPV)</span><b>${esc(c.spv.company_name)} – MST ${esc(c.spv.tax_code)}</b></div><div class="kv"><span>Ngân hàng lưu ký</span><b>${esc(c.spv.custodian)}</b></div>` : ""}
    <div class="kv"><span>Số token sở hữu</span><b>${num(c.tokens)} / ${num(c.asset.total_tokens)}</b></div>
    <div class="kv"><span>Tỷ lệ sở hữu</span><b>${pct(c.ownership_bps)}</b></div>
    <div class="seal"><div class="small muted">Dấu niêm phong số (SHA-256 nội dung xác nhận)</div><div class="mono">${esc(c.seal)}</div>
      <div class="small muted">Gắn với đỉnh chuỗi nhật ký kiểm toán: <span class="mono">${esc(c.audit_head || "—")}</span></div></div>
    <p class="small muted">Giấy xác nhận được trích xuất từ sổ cái phụ của nền tảng. Giá trị pháp lý của quyền sở hữu căn cứ vào Hợp đồng góp vốn/chuyển nhượng phần vốn góp đã ký số và Sổ đăng ký thành viên/cổ đông của SPV.</p>
  </div>
  <div class="row no-print"><button class="btn" data-action="print">🖨️ In / Lưu PDF</button><a class="btn ghost" href="#/portfolio">Quay lại</a></div>`);
}

// ---------- Thông báo ----------
async function viewNotifications() {
  if (!state.me) return needLogin();
  const list = await api("/api/notifications");
  render(`<h2>Thông báo</h2>${
    list.map((n) => `<div class="card notif ${esc(n.severity)} ${Number(n.is_read) ? "" : "unread"}"><b>${esc(n.title)}</b><div>${esc(n.body)}</div><div class="small muted">${esc(date(n.created_at))}</div></div>`).join("") ||
    '<div class="card muted">Không có thông báo.</div>'
  }`);
  if (state.unread > 0) {
    await api("/api/notifications/read", { method: "POST", body: {} });
    state.unread = 0;
    navBar();
  }
}

// ---------- Tài khoản ----------
async function viewAccount(qs = new URLSearchParams()) {
  if (!state.me) {
    render(`
      <div class="grid">
        <div class="card"><h2>Đăng nhập</h2><form data-form="login">
          <div class="field"><label>Email</label><input name="email" type="email" required autocomplete="username" /></div>
          <div class="field"><label>Mật khẩu</label><input name="password" type="password" required autocomplete="current-password" /></div>
          <button class="btn block">Đăng nhập</button></form>
          <div class="notice info small">Tài khoản demo (mật khẩu <b>Demo@12345</b>): admin@demo.vn · owner@demo.vn · owner2@demo.vn · investor@demo.vn · investor2@demo.vn · investor3@demo.vn</div></div>
        <div class="card"><h2>Đăng ký</h2><form data-form="register">
          <div class="field"><label>Họ và tên</label><input name="full_name" required maxlength="120" /></div>
          <div class="field"><label>Email</label><input name="email" type="email" required /></div>
          <div class="field"><label>Số điện thoại</label><input name="phone" maxlength="20" /></div>
          <div class="field"><label>Mật khẩu (≥ 8 ký tự)</label><input name="password" type="password" minlength="8" required autocomplete="new-password" /></div>
          <div class="field"><label>Vai trò</label><select name="role"><option value="INVESTOR">Nhà đầu tư</option><option value="OWNER">Chủ tài sản (muốn niêm yết)</option></select></div>
          <div class="field"><label>Mã giới thiệu (nếu có)</label><input name="ref_code" maxlength="20" value="${esc(qs.get("ref") || localStorage.getItem("tvn_ref") || "")}" /></div>
          <button class="btn block gold">Tạo tài khoản</button></form></div>
      </div>`);
    return;
  }
  const u = state.me;
  const [mine, tvp] = await Promise.all([u.role !== "INVESTOR" ? api("/api/my-assets") : [], api("/api/loyalty")]);
  const refLink = `${location.origin}/#/account?ref=${tvp.ref_code}`;
  render(`
    <div class="card tvp"><div class="row"><h3>⭐ Điểm thưởng TVP</h3><span class="big">${num(tvp.balance)}</span></div>
      <div class="small muted">Dùng để giảm tới ${pct(tvp.rules.max_redeem_bps)} tiền hàng khi mua trên Chợ (1 điểm = ${num(tvp.rules.point_value_vnd)} đ).
        Tích ${num(tvp.rules.shop_buy_per_1000)} điểm/1.000 đ khi mua hàng, ${num(tvp.rules.shop_sell_per_1000)} điểm/1.000 đ khi bán hàng, ${num(tvp.rules.asset_buy_per_1000)} điểm/1.000 đ khi mua token sơ cấp.
        Giới thiệu bạn bè: bạn +${num(tvp.rules.referral_bonus)}, bạn bè +${num(tvp.rules.welcome_bonus)} khi họ hoàn tất eKYC.</div>
      <div class="kv"><span>Mã giới thiệu của bạn</span><b class="mono">${esc(tvp.ref_code)}</b></div>
      <div class="row"><button class="btn sm ghost" data-action="copy" data-text="${esc(refLink)}">📋 Sao chép link giới thiệu</button><span class="small muted">Đã giới thiệu ${esc(tvp.referred)} người</span></div>
      <details><summary class="small">Lịch sử điểm</summary>${tvp.history.map((h) => `<div class="kv"><span>${esc(h.reason_label)}${h.note ? ` · ${esc(h.note)}` : ""} <span class="small muted">${esc(date(h.created_at))}</span></span><b class="${big(h.delta) > 0n ? "up" : "down"}">${big(h.delta) > 0n ? "+" : ""}${num(h.delta)}</b></div>`).join("") || '<p class="small muted">Chưa có.</p>'}</details>
      <p class="small muted">Điểm TVP là điểm thưởng của sàn: không phải tiền, không mua bán, không chuyển cho người khác, không quy đổi ra tiền mặt.</p></div>
    <div class="card"><h2>${esc(u.full_name)}</h2>
      <div class="kv"><span>Email</span><b>${esc(u.email)}</b></div>
      <div class="kv"><span>Vai trò</span><b>${esc(u.role)}</b></div>
      <div class="kv"><span>eKYC</span><b>${pill(u.kyc_status === "VERIFIED" ? "ACTIVE" : u.kyc_status === "REJECTED" ? "HALTED_PLANNING" : "PENDING_REVIEW", { UNSUBMITTED: "Chưa xác thực", PENDING: "Đang duyệt", VERIFIED: "Đã xác thực", REJECTED: "Bị từ chối" }[u.kyc_status])}</b></div>
      ${u.cccd_masked ? `<div class="kv"><span>CCCD</span><b>${esc(u.cccd_masked)}</b></div>` : ""}
      ${u.bank_account_masked ? `<div class="kv"><span>Tài khoản nhận tiền</span><b>${esc(u.bank_name)} ${esc(u.bank_account_masked)}</b></div>` : ""}
      <div class="row"><a class="btn ghost sm" href="#/notifications">🔔 Thông báo</a>${u.role !== "INVESTOR" ? '<a class="btn ghost sm" href="#/list-asset">➕ Niêm yết tài sản</a>' : ""}<button class="btn ghost sm" data-action="logout">Đăng xuất</button></div></div>
    ${
      u.kyc_status === "UNSUBMITTED" || u.kyc_status === "REJECTED"
        ? `<div class="card"><h3>Xác thực danh tính (eKYC)</h3>
            <p class="small muted">Bắt buộc trước khi đầu tư hoặc niêm yết. Bản demo nhập tay; bản vận hành tích hợp eKYC bên thứ ba (OCR CCCD + so khớp khuôn mặt).</p>
            <form data-form="kyc">
              <div class="field"><label>Số CCCD (12 số)</label><input name="cccd_number" pattern="\\d{12}" required /></div>
              <div class="field"><label>Ngân hàng nhận cổ tức</label><input name="bank_name" required /></div>
              <div class="field"><label>Số tài khoản (chính chủ)</label><input name="bank_account_number" required /></div>
              <button class="btn">Gửi hồ sơ</button></form></div>`
        : ""
    }
    ${
      mine.length
        ? `<div class="card"><h3>Tài sản tôi niêm yết</h3>${mine.map((a) => `<div class="kv"><span><a href="#/asset/${esc(a.id)}">${esc(a.asset_code)}</a> ${esc(a.title)}</span><b>${pill(a.status)}</b></div>`).join("")}</div>`
        : ""
    }`);
}

// ---------- Niêm yết tài sản ----------
function typeFields(type) {
  const t = state.meta.asset_types[type];
  return `${t.fields.map((f) => `<div class="field"><label>${esc(f.label)}</label><input name="m_${esc(f.key)}" type="${f.type === "date" ? "date" : f.type === "number" ? "number" : "text"}" /></div>`).join("")}
    <h3>Hồ sơ pháp lý</h3><p class="small muted">Tải bản scan đã che thông tin lên kho lưu trữ của bạn và dán đường dẫn. Mã SHA-256 (tùy chọn) giúp nhà đầu tư đối chiếu bản gốc.</p>
    ${t.requiredDocs.map((d, i) => `<div class="field"><label>${esc(d)}</label><input name="doc_url_${i}" placeholder="https://…" /><input name="doc_sha_${i}" placeholder="SHA-256 (tùy chọn)" /><input type="hidden" name="doc_title_${i}" value="${esc(d)}" /></div>`).join("")}`;
}

async function viewListAsset() {
  if (!state.me) return needLogin();
  if (state.me.role === "INVESTOR") return render('<div class="card">Chỉ tài khoản Chủ tài sản mới được niêm yết.</div>');
  const types = Object.entries(state.meta.asset_types);
  render(`<div class="card"><h1>Niêm yết tài sản mới</h1>
    ${state.me.kyc_status !== "VERIFIED" ? '<div class="notice">Bạn cần hoàn tất eKYC trước khi gửi hồ sơ.</div>' : ""}
    <form data-form="list-asset">
      <div class="field"><label>Loại tài sản</label><select name="asset_type" id="asset-type">${types.map(([k, t]) => `<option value="${k}">${t.icon} ${esc(t.label)}</option>`).join("")}</select></div>
      <div class="field"><label>Tên tài sản</label><input name="title" required maxlength="200" /></div>
      <div class="field"><label>Mô tả</label><textarea name="description" maxlength="5000"></textarea></div>
      <h3>Địa bàn (chỉ công khai tới xã/phường)</h3>
      <p class="small muted">Không ghi số nhà, tên đường, thôn/xóm hay tên tòa nhà. Địa chỉ chi tiết chỉ nộp trong hồ sơ pháp lý đã che cho sàn thẩm định.</p>
      <div class="grid">
        <div class="field"><label>Tỉnh / thành phố</label><input name="province" list="prov-list" maxlength="100" placeholder="vd: Phú Thọ" /><datalist id="prov-list">${state.meta.provinces.map((p) => `<option value="${esc(p)}"></option>`).join("")}</datalist></div>
        <div class="field"><label>Quận / huyện (nếu dùng địa chỉ cũ)</label><input name="district" maxlength="100" /></div>
        <div class="field"><label>Xã / phường / đặc khu</label><input name="ward" maxlength="100" placeholder="vd: Phường Việt Trì" /></div>
        <div class="field"><label>Nơi lưu giữ (tài sản không phải BĐS)</label><input name="location" maxlength="300" placeholder="vd: Két lưu ký ngân hàng" /></div>
      </div>
      <div class="field"><label>Vị trí gần đúng để lọc theo bán kính (làm tròn ~1 km)</label>
        <div class="row"><input name="lat" type="number" step="0.01" min="7" max="24" placeholder="Vĩ độ" /><input name="lng" type="number" step="0.01" min="102" max="118" placeholder="Kinh độ" /><button type="button" class="btn sm ghost" data-action="fill-pos">📍 Lấy vị trí hiện tại</button></div></div>
      <div class="grid">
        <div class="field"><label>Giá trị định giá đề xuất (VND)</label><input name="valuation_amount" type="number" min="1000000" step="10000" required /></div>
        <div class="field"><label>Giá mỗi token (VND)</label><input name="token_price" type="number" min="1000" step="1000" value="10000" required /></div>
        <div class="field"><label>Ngưỡng gọi vốn tối thiểu (%)</label><input name="soft_cap_pct" type="number" min="1" max="100" value="50" required /></div>
        <div class="field"><label>Thu nhập cam kết hàng tháng (VND)</label><input name="monthly_rent_commitment" type="number" min="0" step="1000" value="0" /></div>
      </div>
      <div class="field"><label class="checkbox"><input type="checkbox" name="is_sale_leaseback" /> Bán & thuê lại (giữ quỹ dự phòng 6 tháng thu nhập cam kết)</label></div>
      <div class="field"><label>Nhãn nổi bật (phân tách bằng dấu phẩy)</label><input name="tags" placeholder="vd: Đất sạch 0% nợ, Văn bằng còn hiệu lực 10 năm" /></div>
      <div id="type-fields">${typeFields(types[0][0])}</div>
      <button class="btn gold block">Gửi hồ sơ thẩm định</button>
    </form></div>`);
  document.getElementById("asset-type").addEventListener("change", (e) => {
    document.getElementById("type-fields").innerHTML = typeFields(e.target.value);
  });
}

// ---------- Quản trị ----------
async function viewAdmin(tab) {
  if (state.me?.role !== "ADMIN") return render('<div class="card">Không có quyền truy cập.</div>');
  const o = await api("/api/admin/overview");
  window.__spvs = o.spvs;
  const tabs = [
    ["assets", "Tài sản"],
    ["kyc", `eKYC (${o.pending_kyc.length})`],
    ["batches", "Bảng kê chi"],
    ["spv", "SPV"],
    ["shop", "Chợ"],
    ["loyalty", "Điểm TVP"],
    ["reports", "Kiểm duyệt"],
    ["audit", "Nhật ký kiểm toán"],
  ];
  let body = "";
  if (tab === "assets") {
    const actions = (a) => {
      const b = (act, label, cls = "ghost") => `<button class="btn sm ${cls}" data-action="${act}" data-id="${esc(a.id)}">${label}</button>`;
      if (a.status === "PENDING_REVIEW") return b("adm-approve", "Duyệt niêm yết", "") + b("adm-reject", "Yêu cầu bổ sung");
      if (a.status === "FUNDING") return b("adm-activate", "Hoàn tất gọi vốn", "") + b("adm-fail", "Hủy & hoàn tiền", "danger") + b("adm-halt", "Tạm ngừng");
      if (a.status === "ACTIVE") return b("adm-rent", "Chia cổ tức", "") + b("adm-halt", "Tạm ngừng", "danger") + b("adm-exit", "Tất toán / Thoái vốn");
      if (a.status === "HALTED_PLANNING") return b("adm-resume", "Mở lại GD", "") + b("adm-rent", "Chia cổ tức") + b("adm-exit", "Tất toán / Bồi thường");
      return "";
    };
    body = `
      ${o.proposals.length ? `<div class="card"><h3>Đề xuất đã thông qua chờ thực hiện</h3>${o.proposals.map((p) => `<div class="kv"><span>${esc(p.asset_code)} · ${esc(PROPOSAL[p.proposal_type])} · ${vnd(p.proposed_price)}</span><b>${p.proposal_type === "BUYBACK_DELISTING" ? `<button class="btn sm" data-action="adm-buyback" data-id="${esc(p.id)}">Thực hiện chuộc lại</button>` : `<button class="btn sm" data-action="adm-exit" data-id="${esc(p.asset_id)}">Tất toán</button>`}</b></div>`).join("")}</div>` : ""}
      ${o.assets
        .map(
          (a) => `<div class="card"><div class="row"><a href="#/asset/${esc(a.id)}"><b>${esc(a.asset_code)}</b></a>${pill(a.status)}<span class="small muted">${esc(a.type_label)}</span></div>
          <div class="small">${esc(a.title)}</div>
          <div class="small muted">Định giá ${vnd(a.valuation_amount)} · Đã bán ${num(a.sold_tokens)}/${num(a.total_tokens)} · Soft cap ${num(a.min_funding_tokens)}${Number(a.is_sale_leaseback) ? ` · Quỹ dự phòng ${vnd(a.rent_escrow_balance)}` : ""}</div>
          <div class="row">${actions(a)}</div></div>`,
        )
        .join("")}`;
  } else if (tab === "kyc") {
    body =
      o.pending_kyc
        .map((u) => `<div class="card"><b>${esc(u.full_name)}</b> <span class="small muted">${esc(u.email)}</span>
          <div class="kv"><span>CCCD</span><b>${esc(u.cccd_number)}</b></div><div class="kv"><span>Ngân hàng</span><b>${esc(u.bank_name)} ${esc(u.bank_account_masked)}</b></div>
          <div class="row"><button class="btn sm" data-action="adm-kyc" data-id="${esc(u.id)}" data-ok="1">Duyệt</button><button class="btn sm danger" data-action="adm-kyc" data-id="${esc(u.id)}" data-ok="0">Từ chối</button></div></div>`)
        .join("") || '<div class="card muted">Không có hồ sơ chờ duyệt.</div>';
  } else if (tab === "batches") {
    body = `<div class="notice">Hệ thống <b>không tự chuyển tiền</b>. Tải bảng kê CSV, duyệt chi thủ công trên ứng dụng ngân hàng, rồi bấm “Xác nhận đã chi”.</div>
      <div class="card table-wrap"><table><tr><th>Ngày</th><th>TS</th><th>Loại</th><th class="num">Số dòng</th><th class="num">Tổng tiền</th><th>Trạng thái</th><th></th></tr>
      ${o.batches.map((b) => `<tr><td class="small">${esc(date(b.created_at))}</td><td>${esc(b.asset_code || "Ví")}</td><td>${esc(b.kind)}</td><td class="num">${num(b.line_count)}</td><td class="num">${num(b.total_amount)}</td><td>${b.status === "PAID" ? pill("ACTIVE", "Đã chi") : pill("PENDING_REVIEW", "Chờ duyệt")}</td>
        <td class="num"><button class="btn sm ghost" data-action="adm-csv" data-id="${esc(b.id)}">CSV</button>${b.status !== "PAID" ? ` <button class="btn sm" data-action="adm-paid" data-id="${esc(b.id)}">Xác nhận đã chi</button>` : ""}</td></tr>`).join("")}</table></div>`;
  } else if (tab === "spv") {
    body = `${o.spvs.map((s) => `<div class="card"><b>${esc(s.company_name)}</b><div class="small muted">MST ${esc(s.tax_code)} · Lưu ký: ${esc(s.bank_custodian_name)}</div></div>`).join("")}
      <div class="card"><h3>Thêm SPV</h3><form data-form="spv">
        <div class="field"><label>Tên công ty</label><input name="company_name" required /></div>
        <div class="field"><label>Mã số thuế</label><input name="tax_code" required /></div>
        <div class="field"><label>Ngân hàng lưu ký</label><input name="bank_custodian_name" required /></div>
        <div class="field"><label>URL chứng thư lưu ký</label><input name="custody_certificate_url" /></div>
        <button class="btn">Tạo SPV</button></form></div>`;
  } else if (tab === "loyalty") {
    const st = await api("/api/admin/loyalty");
    body = `<div class="grid three">
        <div class="card"><div class="small muted">Điểm đang lưu hành</div><div class="big">${num(st.outstanding)}</div><div class="small muted">≈ ${vnd(big(st.outstanding) * big(st.rules.point_value_vnd))} nghĩa vụ giảm giá tối đa</div></div>
        <div class="card"><div class="small muted">Đã phát</div><div class="big">${num(st.issued)}</div></div>
        <div class="card"><div class="small muted">Đã dùng</div><div class="big">${num(st.redeemed)}</div></div></div>
      <div class="card"><h3>Quy tắc hiện hành</h3>${Object.entries(st.rules).map(([k, v]) => `<div class="kv"><span class="mono">${esc(k)}</span><b>${num(v)}</b></div>`).join("")}<p class="small muted">Đổi bằng biến môi trường TVP_* rồi khởi động lại (xem DEPLOY.md).</p></div>
      <div class="card"><h3>Điều chỉnh điểm</h3><form data-form="tvp-adjust"><div class="grid">
        <div class="field"><label>Email người dùng</label><input name="email" type="email" required /></div>
        <div class="field"><label>Số điểm (+ cộng / − trừ)</label><input name="delta" type="number" required /></div>
        <div class="field"><label>Lý do (bắt buộc, ghi nhật ký)</label><input name="note" required maxlength="200" /></div></div>
        <button class="btn">Điều chỉnh</button></form></div>`;
  } else if (tab === "shop") {
    const sh = await api("/api/admin/shop");
    const ab = (act, id, label, extra = "", cls = "") => `<button class="btn sm ${cls}" data-action="${act}" data-id="${esc(id)}" ${extra}>${label}</button>`;
    body = `<div class="grid three"><div class="card"><div class="small muted">Giá trị đơn hàng</div><div class="big">${vnd(sh.stats.gmv)}</div></div>
        <div class="card"><div class="small muted">Sàn đang tạm giữ</div><div class="big">${vnd(sh.stats.escrow)}</div></div>
        <div class="card"><div class="small muted">Doanh thu phí Chợ</div><div class="big">${vnd(sh.stats.fee_revenue)}</div></div></div>
      <h3>Người bán</h3>${sh.merchants.map((m) => `<div class="card"><div class="row"><b>${esc(m.business_name)}</b>${pill(m.status === "VERIFIED" ? "ACTIVE" : m.status === "REJECTED" ? "HALTED_PLANNING" : "PENDING_REVIEW", m.status)}</div>
        <div class="small">${esc(m.kind_label)} · ĐKKD ${esc(m.registration_no)} · MST ${esc(m.tax_code)} · ${esc(m.geo_label)} · chủ: ${esc(m.owner)} (${esc(m.email)})${m.vat_invoice ? " · tự xuất HĐ VAT" : ""}</div>
        ${m.licenses.map((l) => `<div class="small">• ${esc(l.label)}: ${esc(l.number)} ${esc(l.issuer || "")}</div>`).join("")}
        <div class="small muted">Đối chiếu số ĐKKD/MST trên Cổng thông tin quốc gia về đăng ký doanh nghiệp và tra cứu MST của cơ quan thuế trước khi duyệt.</div>
        <div class="row">${m.status !== "VERIFIED" ? ab("adm-merchant", m.id, "Xác minh", 'data-ok="1"') : ""}${ab("adm-merchant", m.id, m.status === "VERIFIED" ? "Thu hồi xác minh" : "Chưa đạt", 'data-ok="0"', "danger")}</div></div>`).join("") || '<div class="card muted">Chưa có người bán.</div>'}
      <h3>Sản phẩm chờ duyệt (ngành có điều kiện)</h3>${sh.pending_products.map((p) => `<div class="card"><b><a href="#/product/${esc(p.id)}">${esc(p.title)}</a></b> <span class="small muted">${esc(p.category_label)} › ${esc(p.subcategory_label)} · ${esc(p.merchant.business_name)}</span>
        <div class="small">Chứng nhận: ${esc(p.cert_no || "—")} ${esc(p.cert_issuer || "")}</div>
        <div class="row">${ab("adm-product", p.id, "Duyệt", 'data-ok="1"')}${ab("adm-product", p.id, "Từ chối", 'data-ok="0"', "danger")}</div></div>`).join("") || '<div class="card muted">Không có sản phẩm chờ duyệt.</div>'}
      <h3>Khiếu nại đơn hàng</h3>${sh.disputes.map((o) => `<div class="card"><b>${esc(o.code)}</b> · ${esc(o.merchant_name)} · khách ${esc(o.buyer_name)} · ${vnd(o.total)}<div class="small">Lý do: ${esc(o.dispute_reason)}</div>
        <div class="row">${ab("adm-dispute", o.id, "Hoàn tiền người mua", 'data-refund="1"', "danger")}${ab("adm-dispute", o.id, "Chuyển tiền người bán", 'data-refund="0"')}<button class="btn sm ghost" data-action="dm" data-user="${esc(o.buyer_id)}">Nhắn khách</button><button class="btn sm ghost" data-action="dm" data-user="${esc(o.seller_user_id)}">Nhắn người bán</button></div></div>`).join("") || '<div class="card muted">Không có khiếu nại.</div>'}
      <h3>Yêu cầu đăng ký hộ kinh doanh</h3>${sh.hkd_requests.map((r) => `<div class="card"><b>${esc(r.data.business_name)}</b> · ${esc(r.data.owner_name)} (${esc(r.full_name)}, ${esc(r.email)})
        <div class="small">Ngành: ${esc(r.data.business_line)} · ${esc(r.data.ward)}, ${esc(r.data.province)}${r.data.capital ? ` · vốn ${esc(r.data.capital)}` : ""}${r.data.note ? ` · ${esc(r.data.note)}` : ""}</div>
        <div class="row">${r.status === "OPEN" ? ab("adm-hkd", r.id, "Đánh dấu đã xong") : pill("ACTIVE", "Đã xong")}<button class="btn sm ghost" data-action="dm" data-user="${esc(r.user_id)}">Nhắn người yêu cầu</button></div></div>`).join("") || '<div class="card muted">Chưa có yêu cầu.</div>'}`;
  } else if (tab === "reports") {
    const list = await api("/api/admin/reports");
    body =
      list
        .map(
          (r) => `<div class="card"><div class="row"><b>${r.target_type === "POST" ? "Bài viết" : "Tin nhắn"}</b>${r.status === "OPEN" ? pill("HALTED_PLANNING", "Chưa xử lý") : pill("ACTIVE", "Đã xử lý")}<span class="small muted">${esc(date(r.created_at))} · báo cáo bởi ${esc(r.reporter_name)}</span></div>
          <div class="small">Lý do: ${esc(r.reason) || "—"}</div><p class="pre mono">${esc(r.snapshot)}</p>
          <div class="row">${r.target_type === "POST" && r.post_status === "ACTIVE" ? `<button class="btn sm danger" data-action="adm-hide" data-id="${esc(r.target_id)}">Ẩn bài viết</button>` : ""}${r.status === "OPEN" ? `<button class="btn sm" data-action="adm-resolve" data-id="${esc(r.id)}">Đánh dấu đã xử lý</button>` : ""}</div></div>`,
        )
        .join("") || '<div class="card muted">Không có báo cáo vi phạm.</div>';
    body = `<div class="notice small">Các lần hệ thống tự chặn thông tin liên hệ được ghi ở Nhật ký kiểm toán (hành động CONTACT_INFO_BLOCKED). Người dùng cố tình vi phạm 5 lần/giờ bị khóa gửi 1 giờ.</div>${body}`;
  } else if (tab === "audit") {
    const au = await api("/api/admin/audit");
    body = `<div class="notice ${au.chain.ok ? "info" : "critical"}">Chuỗi băm nhật ký: <b>${au.chain.ok ? "TOÀN VẸN" : `BỊ PHÁ VỠ tại #${esc(au.chain.brokenAt)}`}</b>. Bảng nhật ký chặn UPDATE/DELETE ở tầng cơ sở dữ liệu.</div>
      <div class="card table-wrap"><table><tr><th>#</th><th>Thời gian</th><th>Hành động</th><th>Đối tượng</th><th>Dữ liệu</th></tr>
      ${au.logs.map((l) => `<tr><td>${esc(l.seq)}</td><td class="small">${esc(date(l.created_at))}</td><td>${esc(l.action)}</td><td class="small">${esc(l.entity)}</td><td class="mono">${esc(l.data_json)}</td></tr>`).join("")}</table></div>`;
  }
  render(`<div class="grid three">
      <div class="card"><div class="small muted">Người dùng</div><div class="big">${num(o.stats.users)}</div></div>
      <div class="card"><div class="small muted">Tiền vào tài khoản phong tỏa</div><div class="big">${vnd(o.stats.escrow_inflow)}</div></div>
      <div class="card"><div class="small muted">Chờ duyệt chi</div><div class="big">${vnd(o.stats.pending_payout)}</div></div>
      <div class="card"><div class="small muted">Tổng giá trị khớp lệnh</div><div class="big">${vnd(o.stats.trade_value)}</div></div>
      <div class="card"><div class="small muted">Doanh thu phí giao dịch</div><div class="big">${vnd(o.stats.fee_revenue)}</div></div></div>
    <div class="tabs">${tabs.map(([k, l]) => `<a class="tab ${tab === k ? "active" : ""}" href="#/admin/${k}">${l}</a>`).join("")}</div>${body}`);
}

function previewTable(lines, amountKey = "amount") {
  return `<div class="table-wrap"><table><tr><th>Cổ đông</th><th class="num">Token</th>${amountKey === "net" ? '<th class="num">Gộp</th><th class="num">Thuế</th>' : ""}<th class="num">Nhận</th></tr>
    ${lines.map((l) => `<tr><td>${esc(l.full_name || l.user_id)}</td><td class="num">${num(l.tokens)}</td>${amountKey === "net" ? `<td class="num">${num(l.gross)}</td><td class="num">${num(l.tax)}</td>` : ""}<td class="num">${num(l[amountKey])}</td></tr>`).join("")}</table></div>`;
}


// ---------- Cộng đồng: bài viết, phòng thảo luận, tin nhắn ----------
const RULE_NOTICE = `<div class="notice small">🔒 Không chia sẻ số điện thoại, email, địa chỉ cụ thể, Zalo/WeChat/Telegram/Facebook…, đường link hay số tài khoản để liên hệ, giao dịch ngoài sàn. Tin nhắn riêng giữa chủ tài sản và người mua chỉ được trao đổi thông tin liên hệ <b>sau khi hợp đồng mua token hoàn tất</b>. Hệ thống tự chặn và ghi nhật ký các lần vi phạm.</div>`;
const LISTED = ["FUNDING", "ACTIVE", "HALTED_PLANNING"];

function chatButtons(a) {
  if (!LISTED.includes(a.status)) return "";
  const isOwner = state.me && state.me.id === a.owner_id;
  return `<div class="row">
    ${isOwner ? "" : `<button class="btn sm" data-action="dm" data-user="${esc(a.owner_id)}" data-asset="${esc(a.id)}">💬 Nhắn chủ tài sản</button>`}
    <button class="btn sm ghost" data-action="room" data-asset="${esc(a.id)}">👥 Phòng thảo luận</button>
    <a class="btn sm ghost" href="#/asset/${esc(a.id)}/community">📰 Bài giới thiệu</a></div>`;
}

function postCard(p) {
  const media = p.media
    .map((m) =>
      m.kind === "VIDEO"
        ? `<video controls preload="metadata" playsinline src="/api/media/${esc(m.id)}"></video>`
        : `<a href="/api/media/${esc(m.id)}" target="_blank" rel="noopener"><img loading="lazy" alt="" src="/api/media/${esc(m.id)}" /></a>`,
    )
    .join("");
  const mine = state.me && state.me.id === p.author_id;
  return `<div class="card post">
    <div class="row"><b>${esc(p.author_name)}</b>${p.author_badge ? `<span class="pill st-ACTIVE">${esc(p.author_badge)}</span>` : ""}
      <a class="small" href="#/asset/${esc(p.asset_id)}">${esc(p.asset_code)} · ${esc(p.asset_title)}</a></div>
    <div class="small muted">${esc(date(p.created_at))}</div>
    ${p.body ? `<p class="pre">${esc(p.body)}</p>` : ""}
    ${media ? `<div class="media-grid n${Math.min(p.media.length, 3)}">${media}</div>` : ""}
    <div class="row">
      ${mine ? "" : `<button class="btn sm ghost" data-action="dm" data-user="${esc(p.author_id)}" data-asset="${esc(p.asset_id)}">💬 Nhắn tin</button>`}
      <button class="btn sm ghost" data-action="room" data-asset="${esc(p.asset_id)}">👥 Thảo luận</button>
      ${mine ? "" : `<button class="btn sm ghost" data-action="report" data-type="POST" data-id="${esc(p.id)}">⚑ Báo cáo</button>`}
      ${p.can_delete ? `<button class="btn sm danger" data-action="post-del" data-id="${esc(p.id)}">Xóa</button>` : ""}
      ${state.me?.role === "ADMIN" && !mine ? `<button class="btn sm danger" data-action="adm-hide" data-id="${esc(p.id)}">Ẩn bài</button>` : ""}
    </div></div>`;
}

async function viewCommunity(tab) {
  const tabs = [
    ["feed", "Bài viết"],
    ["live", "🔴 Live & họp chợ"],
    ["inbox", `Tin nhắn${state.chatUnread ? ` (${state.chatUnread})` : ""}`],
  ];
  let body = "";
  if (tab === "live") {
    const [sessions, me] = await Promise.all([api("/api/live"), state.me ? api("/api/community/me") : null]);
    const create = me?.can_post
      ? `<div class="card"><h3>Bắt đầu phát</h3><form data-form="live-create">
          <div class="field"><label>Hình thức</label><select name="kind"><option value="LIVE">🔴 Phát live giới thiệu tài sản (mời thêm 1 người để live đôi)</option><option value="MARKET">🏪 Họp chợ: nhiều chủ tài sản cùng lên sóng (tối đa 6)</option></select></div>
          <div class="field"><label>Tài sản</label><select name="asset_id">${me.listed_assets.map((a) => `<option value="${esc(a.id)}">${esc(a.asset_code)} · ${esc(a.title)}</option>`).join("")}</select></div>
          <div class="field"><label>Tiêu đề</label><input name="title" maxlength="150" placeholder="vd: Giới thiệu lô đất, hỏi đáp trực tiếp" /></div>
          <button class="btn danger">Lên sóng</button></form></div>`
      : '<div class="notice info small">Chủ tài sản đã niêm yết được phát live và mở phiên họp chợ. Mọi người đều có thể xem, bình luận và gọi video nhóm từ mục Tin nhắn.</div>';
    body = `${RULE_NOTICE}${create}${
      sessions
        .map(
          (x) => `<a class="card conv" href="#/live/${esc(x.id)}"><div class="row"><span class="pill st-HALTED_PLANNING">● ${esc(x.kind_label)}</span><b>${esc(x.title)}</b></div>
          <div class="small muted">${esc(x.host_name)}${x.asset ? ` · ${esc(x.asset.asset_code)} ${esc(x.asset.title)}` : ""}</div>
          <div class="small">🎙️ ${esc(x.speakers)} người phát · 👀 ${esc(x.viewers)} người xem · từ ${esc(date(x.created_at))}</div></a>`,
        )
        .join("") || '<div class="card muted">Hiện không có phiên live nào.</div>'
    }`;
  } else if (tab === "inbox") {
    if (!state.me) return needLogin();
    const list = await api("/api/conversations");
    body =
      list
        .map(
          (c) => `<a class="card conv ${big(c.unread) > 0n ? "unread" : ""}" href="#/chat/${esc(c.id)}">
          <div class="row"><b>${esc(c.title)}</b>${c.other_is_owner ? '<span class="pill st-ACTIVE">Chủ tài sản</span>' : ""}${c.contact_unlocked ? '<span class="pill st-FUNDING">Đã mở liên hệ</span>' : ""}${big(c.unread) > 0n ? `<span class="pill st-HALTED_PLANNING">${esc(c.unread)} mới</span>` : ""}</div>
          ${c.asset ? `<div class="small muted">Về ${esc(c.asset.asset_code)} · ${esc(c.asset.title)}</div>` : ""}
          ${c.last_message ? `<div class="small">${c.last_message.mine ? "Bạn: " : ""}${esc(c.last_message.body)}</div><div class="small muted">${esc(date(c.last_message.created_at))}</div>` : ""}</a>`,
        )
        .join("") || '<div class="card muted">Chưa có tin nhắn. Mở trang một tài sản và bấm “Nhắn chủ tài sản”, hoặc vào “Phòng thảo luận” để trò chuyện với các nhà đầu tư khác.</div>';
  } else {
    const [posts, me] = await Promise.all([api("/api/posts"), state.me ? api("/api/community/me") : null]);
    const composer = me?.can_post
      ? `<div class="card"><h3>Đăng bài giới thiệu tài sản</h3>
          <form data-form="post">
            <div class="field"><label>Tài sản</label><select name="asset_id">${me.listed_assets.map((a) => `<option value="${esc(a.id)}">${esc(a.asset_code)} · ${esc(a.title)}</option>`).join("")}</select></div>
            <div class="field"><label>Nội dung (tối đa 3.000 ký tự)</label><textarea name="body" rows="4" maxlength="3000"></textarea></div>
            <div class="field"><label>Ảnh JPEG/PNG (≤ 5 MB) hoặc video MP4/WebM (≤ ${esc(state.meta.max_video_mb ?? 30)} MB), tối đa 6 tệp</label><input name="files" type="file" multiple accept="image/jpeg,image/png,video/mp4,video/webm" /></div>
            <p class="small muted">Ảnh được tự động xóa dữ liệu vị trí GPS/EXIF. Không chèn số điện thoại, địa chỉ, mã QR Zalo… vào ảnh/video: bài vi phạm sẽ bị ẩn.</p>
            <button class="btn">Đăng bài</button></form></div>`
      : state.me
        ? '<div class="notice info small">Chỉ chủ tài sản đã được sàn duyệt niêm yết mới được đăng bài quảng bá. Bạn vẫn có thể trò chuyện trong phòng thảo luận và nhắn tin cho chủ tài sản.</div>'
        : "";
    body = `${RULE_NOTICE}${composer}${posts.map(postCard).join("") || '<div class="card muted">Chưa có bài viết.</div>'}`;
  }
  render(`<h2>Cộng đồng</h2><div class="tabs">${tabs.map(([k, l]) => `<a class="tab ${tab === k ? "active" : ""}" href="#/community/${k}">${l}</a>`).join("")}</div>${body}`);
}

function msgHtml(m, room) {
  return `<div class="msg ${m.mine ? "mine" : ""}" data-seq="${esc(m.seq)}">
    ${!m.mine && room ? `<div class="small"><b>${esc(m.sender_name)}</b>${m.sender_badge ? ` <span class="pill st-ACTIVE">${esc(m.sender_badge)}</span>` : ""}</div>` : ""}
    <div class="pre">${esc(m.body)}</div>
    <div class="small muted">${esc(date(m.created_at))}
      ${m.mine ? "" : `${room ? ` · <a href="#" data-action="dm" data-user="${esc(m.sender_id)}">Nhắn riêng</a>` : ""} · <a href="#" data-action="report" data-type="MESSAGE" data-id="${esc(m.seq)}">Báo cáo</a>`}</div></div>`;
}

async function viewChat(id) {
  if (!state.me) return needLogin();
  const r = await api(`/api/conversations/${encodeURIComponent(id)}/messages`);
  const c = r.conversation;
  const room = c.kind === "ROOM";
  let lastSeq = r.messages.at(-1)?.seq ?? 0;
  const notice = c.contact_unlocked
    ? '<div class="notice info small">✅ Một bên đã hoàn tất hợp đồng mua token tài sản của bên kia: hai bạn được phép trao đổi thông tin liên hệ trong cuộc trò chuyện này.</div>'
    : RULE_NOTICE;
  render(`<div class="row"><a class="btn sm ghost" href="#/community/inbox">← Tin nhắn</a><h2>${esc(c.title)}</h2><button class="btn sm" data-action="start-call" data-id="${esc(c.id)}">📹 Gọi video</button></div>
    ${r.active_call ? `<div class="notice info"><b>Đang có cuộc gọi video.</b> <a class="btn sm" href="#/live/${esc(r.active_call)}">Tham gia cuộc gọi</a></div>` : ""}
    ${c.asset ? `<div class="small muted">Tài sản: <a href="#/asset/${esc(c.asset.id)}">${esc(c.asset.asset_code)} · ${esc(c.asset.title)}</a></div>` : ""}
    ${notice}
    <div class="card chat-box" id="chat-box">${r.messages.map((m) => msgHtml(m, room)).join("") || '<div class="muted small" id="chat-empty">Chưa có tin nhắn.</div>'}</div>
    <form data-form="msg" data-id="${esc(c.id)}" class="chat-form"><textarea name="body" rows="2" maxlength="2000" placeholder="Nhập tin nhắn…" required></textarea><button class="btn">Gửi</button></form>`);
  const box = document.getElementById("chat-box");
  box.scrollTop = box.scrollHeight;
  const poll = async () => {
    if (!document.getElementById("chat-box")) return;
    const n = await api(`/api/conversations/${encodeURIComponent(id)}/messages?after=${lastSeq}`).catch(() => null);
    if (!n?.messages.length) return;
    document.getElementById("chat-empty")?.remove();
    const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
    for (const m of n.messages) {
      if (box.querySelector(`[data-seq="${CSS.escape(String(m.seq))}"]`)) continue;
      box.insertAdjacentHTML("beforeend", msgHtml(m, room));
    }
    lastSeq = n.messages.at(-1).seq;
    if (atBottom) box.scrollTop = box.scrollHeight;
  };
  state.chatPoll = poll;
  state.poll = setInterval(poll, 4000);
  if (state.chatUnread) refreshMe().then(navBar);
}

async function uploadFile(file) {
  if (!["image/jpeg", "image/png", "video/mp4", "video/webm"].includes(file.type)) throw new Error(`${file.name}: chỉ nhận ảnh JPEG/PNG hoặc video MP4/WebM`);
  const res = await fetch("/api/media", { method: "POST", headers: { "Content-Type": file.type, Authorization: `Bearer ${state.token}` }, body: file });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${file.name}: ${data.error || `Lỗi ${res.status}`}`);
  return data.id;
}


// ---------- Live / live đôi / họp chợ / gọi video nhóm (WebRTC) ----------
async function viewLiveRoom(id) {
  if (!state.me) return needLogin();
  const j = await api(`/api/live/${encodeURIComponent(id)}/join`, { method: "POST", body: {} });
  const S = j.session;
  const me = { id: j.peer_id, token: j.token, role: j.role, name: state.me.full_name };
  const peers = new Map(j.peers.map((p) => [p.peer_id, p]));
  const pcs = new Map();
  let local = null;
  let closed = false;
  const isHost = state.me.id === S.host_id;
  const post = (path, body) => api(`/api/live/${encodeURIComponent(id)}/${path}`, { method: "POST", body: { token: me.token, ...body } });

  render(`<div class="row"><a class="btn sm ghost" href="${S.kind === "CALL" ? `#/chat/${esc(S.conversation_id)}` : "#/live"}">← Rời</a>
      <span class="pill st-HALTED_PLANNING">● ${esc(S.kind_label)}</span><h2>${esc(S.title)}</h2></div>
    ${S.asset ? `<div class="small muted">Tài sản: <a href="#/asset/${esc(S.asset.id)}">${esc(S.asset.asset_code)} · ${esc(S.asset.title)}</a> · Chủ phiên: ${esc(S.host_name)}</div>` : ""}
    <div class="video-grid" id="vgrid"></div>
    <div class="row live-ctl" id="live-ctl"></div>
    <div class="grid"><div class="card"><h3>Bình luận</h3><div class="live-chat" id="lchat"></div>
      <form data-form="live-chat" class="chat-form"><input name="body" maxlength="500" placeholder="Bình luận…" autocomplete="off" required /><button class="btn sm">Gửi</button></form></div>
      <div class="card"><h3>Người tham gia</h3><div id="lpeers"></div></div></div>
    <div class="notice small">🔒 Không đọc số điện thoại, địa chỉ cụ thể, Zalo… trên sóng để giao dịch ngoài sàn. Bình luận chứa thông tin liên hệ sẽ bị chặn tự động. Kết nối là ngang hàng: thiết bị của bạn kết nối trực tiếp với người đang phát.</div>`);
  const grid = document.getElementById("vgrid");

  const tile = (peerId, name, badge) => {
    let t = grid.querySelector(`[data-peer="${CSS.escape(peerId)}"]`);
    grid.querySelector(".vempty")?.remove();
    if (!t) {
      t = document.createElement("div");
      t.className = "vtile";
      t.dataset.peer = peerId;
      t.innerHTML = `<video autoplay playsinline></video><span class="vname"></span>`;
      grid.appendChild(t);
    }
    t.querySelector(".vname").textContent = `${name}${badge ? ` · ${badge}` : ""}`;
    return t.querySelector("video");
  };
  const dropTile = (peerId) => grid.querySelector(`[data-peer="${CSS.escape(peerId)}"]`)?.remove();
  const renderPeers = () => {
    const all = [{ peer_id: me.id, name: `${me.name} (bạn)`, role: me.role }, ...peers.values()];
    document.getElementById("lpeers").innerHTML = all
      .map(
        (p) => `<div class="kv"><span>${p.role === "speaker" ? "🎙️" : "👀"} ${esc(p.name)} ${p.badge ? `<span class="pill st-ACTIVE">${esc(p.badge)}</span>` : ""}</span><b>${
          isHost && p.peer_id !== me.id
            ? p.role === "speaker"
              ? `<button class="btn sm ghost" data-action="live-role" data-peer="${esc(p.peer_id)}" data-role="viewer">Mời xuống</button>`
              : `<button class="btn sm" data-action="live-role" data-peer="${esc(p.peer_id)}" data-role="speaker">Mời lên sóng</button>`
            : ""
        }</b></div>`,
      )
      .join("");
    const speakers = all.filter((p) => p.role === "speaker").length;
    document.getElementById("live-ctl").innerHTML = `
      ${me.role === "speaker" ? `<button class="btn sm ghost" data-action="live-mic">🎤 Tắt/bật mic</button><button class="btn sm ghost" data-action="live-cam">📷 Tắt/bật camera</button>` : ""}
      ${me.role === "viewer" && !isHost ? `<button class="btn sm" data-action="live-raise">✋ Xin lên sóng</button>` : ""}
      ${isHost || state.me.role === "ADMIN" ? `<button class="btn sm danger" data-action="live-end">Kết thúc phiên</button>` : ""}
      <span class="small muted">🎙️ ${speakers}/${esc(S.max_speakers)} người phát · 👀 ${all.length - speakers} người xem</span>`;
    if (!grid.querySelector(".vtile")) grid.innerHTML = '<div class="muted small vempty">Chưa có ai đang phát hình.</div>';
    else grid.querySelector(".vempty")?.remove();
  };

  async function startMedia() {
    if (local) return;
    try {
      local = await navigator.mediaDevices.getUserMedia({ audio: true, video: { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 24, max: 30 } } });
    } catch {
      toast("Không mở được camera/micro. Hãy cho phép quyền camera và micro cho trang này.", true);
      local = new MediaStream();
    }
    grid.querySelector(".vempty")?.remove();
    const v = tile(me.id, `${me.name} (bạn)`, "");
    v.muted = true;
    v.srcObject = local;
  }
  function stopMedia() {
    for (const t of local?.getTracks() ?? []) t.stop();
    local = null;
    dropTile(me.id);
  }

  function makePc(peerId) {
    pcs.get(peerId)?.close();
    const pc = new RTCPeerConnection({ iceServers: j.ice_servers });
    pcs.set(peerId, pc);
    pc.onicecandidate = (e) => e.candidate && post("signal", { to: peerId, data: { candidate: e.candidate } }).catch(() => {});
    pc.ontrack = (e) => {
      const p = peers.get(peerId);
      const v = tile(peerId, p?.name ?? "", p?.badge ?? "");
      v.srcObject = e.streams[0] ?? new MediaStream([e.track]);
      v.play().catch(() => {});
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed") toast("Không kết nối được với một người tham gia (mạng chặn). Quản trị cần cấu hình máy chủ TURN.", true);
    };
    return pc;
  }
  async function call(peerId) {
    const pc = makePc(peerId);
    if (me.role === "speaker" && local) for (const t of local.getTracks()) pc.addTrack(t, local);
    else {
      pc.addTransceiver("video", { direction: "recvonly" });
      pc.addTransceiver("audio", { direction: "recvonly" });
    }
    await pc.setLocalDescription(await pc.createOffer());
    await post("signal", { to: peerId, data: { sdp: pc.localDescription } });
  }
  const needLink = (p) => me.role === "speaker" || p.role === "speaker";
  async function connectAll() {
    for (const p of peers.values()) if (needLink(p)) await call(p.peer_id).catch(() => {});
  }
  async function onSignal({ from, data }) {
    if (data.sdp?.type === "offer") {
      const pc = makePc(from);
      await pc.setRemoteDescription(data.sdp);
      if (me.role === "speaker" && local) for (const t of local.getTracks()) pc.addTrack(t, local);
      await pc.setLocalDescription(await pc.createAnswer());
      await post("signal", { to: from, data: { sdp: pc.localDescription } });
    } else if (data.sdp?.type === "answer") {
      await pcs.get(from)?.setRemoteDescription(data.sdp);
    } else if (data.candidate) {
      await pcs.get(from)?.addIceCandidate(data.candidate).catch(() => {});
    }
  }

  const es = new EventSource(`/api/live/${encodeURIComponent(id)}/events?token=${encodeURIComponent(me.token)}`);
  const on = (ev, fn) => es.addEventListener(ev, (e) => fn(JSON.parse(e.data)));
  on("signal", (d) => onSignal(d).catch(() => {}));
  on("peer-joined", (p) => {
    peers.set(p.peer_id, p);
    renderPeers();
  });
  on("peer-left", ({ peer_id }) => {
    peers.delete(peer_id);
    pcs.get(peer_id)?.close();
    pcs.delete(peer_id);
    dropTile(peer_id);
    renderPeers();
  });
  on("role", async ({ peer_id, role }) => {
    if (peer_id === me.id) {
      me.role = role;
      for (const pc of pcs.values()) pc.close();
      pcs.clear();
      for (const p of peers.values()) if (p.role !== "speaker") dropTile(p.peer_id);
      if (role === "speaker") {
        toast("Bạn đã được mời lên sóng");
        await startMedia();
      } else stopMedia();
      renderPeers();
      await connectAll();
    } else {
      const p = peers.get(peer_id);
      if (p) p.role = role;
      if (role !== "speaker") {
        dropTile(peer_id);
        if (me.role !== "speaker") {
          pcs.get(peer_id)?.close();
          pcs.delete(peer_id);
        }
      }
      renderPeers();
    }
  });
  on("chat", (m) => {
    const box = document.getElementById("lchat");
    if (!box) return;
    box.insertAdjacentHTML("beforeend", `<div class="small"><b>${esc(m.name)}</b>${m.badge ? ` <span class="pill st-ACTIVE">${esc(m.badge)}</span>` : ""}: <span class="pre">${esc(m.body)}</span></div>`);
    box.scrollTop = box.scrollHeight;
  });
  on("raise", (p) => isHost && toast(`✋ ${p.name} xin lên sóng. Bấm “Mời lên sóng” trong danh sách người tham gia.`));
  on("ended", () => {
    toast("Phiên đã kết thúc");
    cleanup();
    if (document.getElementById("vgrid")) location.hash = S.kind === "CALL" ? `#/chat/${S.conversation_id}` : "#/live";
  });
  on("kicked", () => {
    toast("Bạn đã mở phiên này ở thiết bị/tab khác", true);
    cleanup(false);
  });

  function cleanup(sendLeave = true) {
    if (closed) return;
    closed = true;
    es.close();
    for (const pc of pcs.values()) pc.close();
    pcs.clear();
    stopMedia();
    window.removeEventListener("pagehide", onHide);
    if (sendLeave) navigator.sendBeacon?.(`/api/live/${encodeURIComponent(id)}/leave`, JSON.stringify({ token: me.token }));
  }
  const onHide = () => cleanup();
  window.addEventListener("pagehide", onHide);
  state.liveCleanup = cleanup;
  state.live = { id, me, post, get local() { return local; } };

  if (me.role === "speaker") await startMedia();
  renderPeers();
  await connectAll();
}



// ---------- Chế độ Bán: bảng điều khiển ----------
async function viewSeller() {
  if (!state.me) return needLogin();
  const d = await api("/api/seller/dashboard");
  const tile = (label, value, href, cls = "") => `<a class="card stat ${cls}" href="${href}"><div class="small muted">${label}</div><div class="big">${value}</div></a>`;
  const shop = d.merchant
    ? `${d.merchant.status !== "VERIFIED" ? `<div class="notice">Gian hàng <b>${esc(d.merchant.business_name)}</b>: ${d.merchant.status === "PENDING" ? "đang chờ sàn xác minh" : `chưa đạt – ${esc(d.merchant.review_note)}`}.</div>` : ""}
      <div class="grid stats">
        ${tile("Đơn chờ giao", num(d.orders.to_ship), "#/orders/merchant", big(d.orders.to_ship) > 0n ? "hot" : "")}
        ${tile("Đang giao", num(d.orders.shipping), "#/orders/merchant")}
        ${tile("Khiếu nại", num(d.orders.disputed), "#/orders/merchant", big(d.orders.disputed) > 0n ? "hot" : "")}
        ${tile("Doanh thu tháng này", vnd(d.revenue_month), "#/orders/merchant")}
        ${tile("Tổng doanh thu đã nhận", vnd(d.revenue_total), "#/portfolio")}
        ${tile("Sàn đang tạm giữ", vnd(d.escrow_pending), "#/orders/merchant")}
        ${tile("Tin nhắn chưa đọc", num(d.chat_unread), "#/community/inbox", big(d.chat_unread) > 0n ? "hot" : "")}
        ${tile("Sản phẩm đang bán", num(d.products.active), "#/merchant")}
        ${tile("Chờ sàn duyệt", num(d.products.pending), "#/merchant")}
      </div>
      ${d.low_stock.length ? `<div class="card"><h3>⚠️ Sắp hết hàng</h3>${d.low_stock.map((p) => `<div class="kv"><span><a href="#/product/${esc(p.id)}">${esc(p.title)}</a></span><b class="${big(p.stock) === 0n ? "down" : ""}">${num(p.stock)} ${esc(p.unit)}</b></div>`).join("")}</div>` : ""}
      ${d.products.rejected.length ? `<div class="card"><h3>Sản phẩm bị từ chối</h3>${d.products.rejected.map((p) => `<div class="kv"><span>${esc(p.title)}</span><b class="small">${esc(p.review_note)}</b></div>`).join("")}</div>` : ""}
      <div class="card"><h3>Đơn gần đây</h3>${d.recent_orders.map((o) => `<div class="kv"><span>${esc(o.code)} <span class="small muted">${esc(date(o.created_at))}</span></span><b>${pill(ORDER_PILL[o.status], ORDER_ST[o.status])} ${vnd(o.total)}</b></div>`).join("") || '<p class="small muted">Chưa có đơn.</p>'}</div>`
    : `<div class="card"><h3>Bạn chưa có gian hàng trên Chợ</h3><p class="small muted">Đăng ký người bán (hộ kinh doanh / doanh nghiệp) để bán hàng hóa, dịch vụ.</p><a class="btn" href="#/merchant">🏪 Đăng ký bán hàng</a></div>`;
  const assets = d.assets.length
    ? `<div class="card"><h3>Tài sản niêm yết</h3>${d.assets.map((a) => `<div class="kv"><span><a href="#/asset/${esc(a.id)}">${esc(a.asset_code)}</a> ${esc(a.title)} <span class="small muted">${esc(a.holders)} cổ đông</span></span><b>${pill(a.status)} ${ratio(a.sold_tokens, a.total_tokens)}%</b></div>`).join("")}
        <div class="row"><a class="btn sm ghost" href="#/list-asset">➕ Niêm yết thêm</a><a class="btn sm ghost" href="#/live">🔴 Phát live</a></div></div>`
    : "";
  render(`<div class="row"><h2>Tổng quan bán hàng</h2>${d.live_now.length ? `<a class="btn sm danger" href="#/live/${esc(d.live_now[0].id)}">● Đang live</a>` : ""}</div>${shop}${assets}`);
}

// ---------- Cổng quản trị: đăng nhập 2 lớp ----------
function viewAdminLogin() {
  render(`<div class="card admin-login"><h2>🛡️ Đăng nhập quản trị</h2>
    <form data-form="admin-login">
      <div class="field"><label>Email</label><input name="email" type="email" required autocomplete="username" /></div>
      <div class="field"><label>Mật khẩu</label><input name="password" type="password" required autocomplete="current-password" /></div>
      <div class="field"><label>Mã xác thực 2 lớp (6 số trong ứng dụng Authenticator)</label><input name="otp" inputmode="numeric" pattern="\\d{6}" maxlength="6" autocomplete="one-time-code" placeholder="Bỏ trống nếu chưa bật 2FA" /></div>
      <button class="btn block">Đăng nhập</button></form>
    <p class="small muted">Phiên quản trị tự hết hạn sau 2 giờ hoặc khi đóng tab. Không dùng máy tính công cộng.</p></div>`);
}

function viewAdminGate() {
  const a = state.admin;
  if (a.reason === "HOST") return render('<div class="card notice critical">Chỉ truy cập quản trị qua tên miền quản trị đã cấu hình.</div>');
  if (a.reason === "IP") return render('<div class="card notice critical">Địa chỉ IP hiện tại không nằm trong danh sách được phép truy cập quản trị.</div>');
  if (a.totp_enabled) {
    return render(`<div class="card"><h2>Cần mã xác thực 2 lớp</h2><p>Tài khoản đã bật 2FA. Đăng xuất rồi đăng nhập lại kèm mã 6 số.</p><button class="btn" data-action="logout">Đăng nhập lại</button></div>`);
  }
  render(`<div class="card"><h2>Bật xác thực 2 lớp (bắt buộc)</h2>
    <ol class="small">
      <li>Cài ứng dụng <b>Google Authenticator</b> hoặc <b>Microsoft Authenticator</b> trên điện thoại.</li>
      <li>Bấm “Tạo khóa”, rồi trong ứng dụng chọn <b>Thêm tài khoản → Nhập khóa thiết lập</b> và nhập khóa hiện ra (loại: dựa trên thời gian).</li>
      <li>Nhập mã 6 số ứng dụng hiển thị để xác nhận.</li></ol>
    <div id="totp-box"><button class="btn" data-action="totp-setup">Tạo khóa</button></div>
    <p class="small muted">Mất điện thoại? Người quản lý máy chủ chạy <code>node src/admin-2fa-reset.js &lt;email&gt;</code> để đặt lại.</p></div>`);
}
// ---------- Chợ hàng hóa & dịch vụ ----------
let shopMeta = null;
const getShopMeta = async () => (shopMeta ??= await api("/api/shop/meta"));
const CART_KEY = "tvn_cart";
const cart = () => JSON.parse(localStorage.getItem(CART_KEY) || "[]");
const saveCart = (c) => localStorage.setItem(CART_KEY, JSON.stringify(c));
const ORDER_ST = { PAID: "Đã thanh toán · chờ giao", SHIPPED: "Đang giao / đã xác nhận", COMPLETED: "Hoàn tất", CANCELLED: "Đã hủy", DISPUTED: "Đang khiếu nại", REFUNDED: "Đã hoàn tiền" };
const ORDER_PILL = { PAID: "PENDING_REVIEW", SHIPPED: "FUNDING", COMPLETED: "ACTIVE", CANCELLED: "DELISTED", DISPUTED: "HALTED_PLANNING", REFUNDED: "DELISTED" };
const SHOP_FILTERS = ["category", "subcategory", "q", "province", "ward", "price_min", "price_max", "vat", "cert", "trace", "merchant_kind", "radius_km", "lat", "lng"];

function productCard(p) {
  const img = p.media.find((m) => m.kind === "IMAGE");
  return `<a class="card asset-card" href="#/product/${esc(p.id)}">
    ${img ? `<img class="pcover" loading="lazy" alt="" src="/api/media/${esc(img.id)}" />` : `<div class="cover"><span class="emoji">${esc(shopMeta.categories[p.category]?.icon || "🛍️")}</span></div>`}
    <div class="asset-body">
      <div class="small muted">${esc(p.subcategory_label)} · 📍 ${esc(p.geo_label)}${p.distance_km != null ? ` · ${esc(String(p.distance_km).replace(".", ","))} km` : ""}</div>
      <h3>${esc(p.title)}</h3>
      <div class="tags">${p.merchant.verified ? '<span class="tag">✔ Đã xác minh</span>' : ""}${p.has_vat ? '<span class="tag">Hóa đơn VAT</span>' : ""}${p.has_cert ? '<span class="tag">Có chứng nhận</span>' : ""}${p.has_trace ? '<span class="tag">Truy xuất nguồn gốc</span>' : ""}</div>
      <div class="kv"><span>${esc(p.merchant.business_name)}</span><b>${p.kind === "LEAD" ? "Tư vấn" : vnd(p.price)}</b></div>
    </div></a>`;
}

async function viewShop(qs) {
  const meta = await getShopMeta();
  const f = Object.fromEntries(SHOP_FILTERS.map((k) => [k, qs.get(k) || ""]));
  const params = new URLSearchParams(Object.entries(f).filter(([, v]) => v));
  const list = await api(`/api/shop/products?${params}`);
  const link = (over) => `#/shop?${new URLSearchParams(Object.entries({ ...f, ...over }).filter(([, v]) => v))}`;
  const cat = meta.categories[f.category];
  const opt = (v, label, cur) => `<option value="${esc(v)}" ${v === cur ? "selected" : ""}>${esc(label)}</option>`;
  const chk = (k, label) => `<label class="checkbox"><input type="checkbox" name="${k}" ${f[k] ? "checked" : ""} /> ${label}</label>`;
  const n = cart().reduce((s, i) => s + i.qty, 0);
  render(`
    <section class="card">
      <div class="row"><h1>Chợ hàng hóa & dịch vụ</h1><a class="btn sm ghost" href="#/cart">🛒 Giỏ hàng${n ? ` (${n})` : ""}</a><a class="btn sm ghost" href="#/orders">📦 Đơn hàng</a><a class="btn sm gold" href="#/merchant">🏪 Bán hàng</a></div>
      <p class="small muted">Người bán là hộ kinh doanh / doanh nghiệp đã được sàn xác minh. Tiền hàng được sàn tạm giữ, chỉ chuyển cho người bán khi bạn xác nhận đã nhận hàng/dịch vụ. Chưa có hộ kinh doanh? <a href="#/merchant">Sàn hỗ trợ đăng ký</a>.</p>
      <form data-form="shop-search">
        <div class="row"><input name="q" placeholder="Tìm sản phẩm, dịch vụ, người bán…" value="${esc(f.q)}" /><button class="btn">Tìm</button></div>
        <details class="filters" ${["province", "ward", "price_min", "price_max", "vat", "cert", "trace", "merchant_kind", "radius_km"].some((k) => f[k]) ? "open" : ""}><summary>Bộ lọc</summary>
          <div class="grid">
            ${cat ? `<div class="field"><label>Nhóm</label><select name="subcategory"><option value="">Tất cả ${esc(cat.label)}</option>${Object.entries(cat.subs).map(([k, d]) => opt(k, d.label, f.subcategory)).join("")}</select></div>` : ""}
            <div class="field"><label>Tỉnh / thành phố</label><select name="province"><option value="">Tất cả</option>${state.meta.provinces.map((p) => opt(p, p, f.province)).join("")}</select></div>
            <div class="field"><label>Xã / phường</label><input name="ward" value="${esc(f.ward)}" /></div>
            <div class="field"><label>Giá từ (đ)</label><input name="price_min" type="number" min="0" value="${esc(f.price_min)}" /></div>
            <div class="field"><label>Giá đến (đ)</label><input name="price_max" type="number" min="0" value="${esc(f.price_max)}" /></div>
            <div class="field"><label>Người bán</label><select name="merchant_kind">${opt("", "Tất cả", f.merchant_kind)}${opt("HOUSEHOLD", "Hộ kinh doanh", f.merchant_kind)}${opt("COMPANY", "Doanh nghiệp", f.merchant_kind)}</select></div>
            <div class="field"><label>Bán kính quanh tôi</label><select name="radius_km">${opt("", "Không giới hạn", f.radius_km)}${["2", "5", "10", "20", "50", "100"].map((k) => opt(k, `${k} km`, f.radius_km)).join("")}</select>
              <input type="hidden" name="lat" value="${esc(f.lat)}" /><input type="hidden" name="lng" value="${esc(f.lng)}" /></div>
          </div>
          <div class="row">${chk("vat", "Xuất hóa đơn VAT")}${chk("cert", "Có giấy chứng nhận (ATTP, công bố…)")}${chk("trace", "Truy xuất nguồn gốc")}</div>
          <div class="row"><button class="btn sm">Áp dụng</button><a class="btn sm ghost" href="${link({ province: "", ward: "", price_min: "", price_max: "", vat: "", cert: "", trace: "", merchant_kind: "", radius_km: "", lat: "", lng: "" })}">Xóa lọc</a></div>
        </details>
      </form>
    </section>
    <div class="chips">
      <a class="chip ${f.category ? "" : "active"}" href="${link({ category: "", subcategory: "" })}">Tất cả</a>
      ${Object.entries(meta.categories).map(([k, c]) => `<a class="chip ${f.category === k ? "active" : ""}" href="${link({ category: k, subcategory: "" })}">${c.icon} ${esc(c.label)}</a>`).join("")}
    </div>
    ${cat ? `<div class="chips">${Object.entries(cat.subs).map(([k, d]) => `<a class="chip ${f.subcategory === k ? "active" : ""}" href="${link({ subcategory: f.subcategory === k ? "" : k })}">${esc(d.label)}</a>`).join("")}</div>` : ""}
    ${f.category === "HEALTH" ? `<div class="notice critical"><b>Cấp cứu?</b> Gọi ngay <a class="btn sm danger" href="tel:115">🚑 115</a> — không đặt dịch vụ qua sàn trong trường hợp khẩn cấp. Sàn chỉ bán thuốc không kê đơn; thuốc kê đơn cần đơn của bác sĩ tại nhà thuốc.</div>` : ""}
    ${f.category === "FOOD" ? '<div class="notice info small">Thực phẩm phải có Giấy chứng nhận ATTP hoặc bản tự công bố; lọc “Truy xuất nguồn gốc” để xem hàng có mã truy xuất. Đặc sản địa phương: chọn nhóm “Đặc sản địa phương” và lọc theo tỉnh.</div>' : ""}
    ${f.category === "INSURANCE" ? '<div class="notice info small">Sản phẩm bảo hiểm do doanh nghiệp/đại lý bảo hiểm được cấp phép cung cấp. Bấm “Đăng ký tư vấn” để trao đổi qua tin nhắn trên sàn; hợp đồng ký với doanh nghiệp bảo hiểm.</div>' : ""}
    <p class="small muted">${list.length} kết quả</p>
    <div class="grid three">${list.map(productCard).join("") || '<div class="card muted">Chưa có sản phẩm phù hợp.</div>'}</div>`);
}

async function viewProduct(id) {
  await getShopMeta();
  const p = await api(`/api/shop/products/${encodeURIComponent(id)}`);
  const m = p.merchant;
  const mine = state.me && state.me.id === p.seller_user_id;
  const media = p.media
    .map((x) => (x.kind === "VIDEO" ? `<video controls preload="metadata" playsinline src="/api/media/${esc(x.id)}"></video>` : `<img loading="lazy" alt="" src="/api/media/${esc(x.id)}" />`))
    .join("");
  const buy =
    p.kind === "LEAD"
      ? `<button class="btn block" data-action="consult" data-id="${esc(p.id)}">💬 Đăng ký tư vấn</button>`
      : `<div class="row"><input id="qty" type="number" min="1" value="1" ${p.kind === "GOODS" ? `max="${esc(p.stock)}"` : ""} /><button class="btn gold" data-action="add-cart" data-id="${esc(p.id)}">${p.booking ? "📅 Đặt lịch" : p.kind === "SERVICE" ? "Đăng ký" : "🛒 Thêm vào giỏ"}</button></div>
         ${p.kind === "GOODS" ? `<div class="small muted">Còn ${num(p.stock)} ${esc(p.unit)}</div>` : ""}`;
  render(`
    ${p.status !== "ACTIVE" ? `<div class="notice">Trạng thái: <b>${esc({ PENDING: "Chờ sàn duyệt", REJECTED: `Bị từ chối – ${p.review_note}`, HIDDEN: "Đang ẩn" }[p.status] ?? p.status)}</b></div>` : ""}
    <div class="card">
      <div class="small muted"><a href="#/shop?category=${esc(p.category)}">${esc(p.category_label)}</a> › <a href="#/shop?category=${esc(p.category)}&subcategory=${esc(p.subcategory)}">${esc(p.subcategory_label)}</a></div>
      <h1>${esc(p.title)}</h1>
      ${media ? `<div class="media-grid n${Math.min(p.media.length, 3)}">${media}</div>` : ""}
      <div class="big">${p.kind === "LEAD" ? "Báo giá theo tư vấn" : `${vnd(p.price)} / ${esc(p.unit)}`}</div>
      ${p.description ? `<p class="pre">${esc(p.description)}</p>` : ""}
      ${p.cert_no ? `<div class="kv"><span>${esc(shopMeta.categories[p.category].subs[p.subcategory].cert || "Chứng nhận")}</span><b>${esc(p.cert_no)}${p.cert_issuer ? ` · ${esc(p.cert_issuer)}` : ""}</b></div>` : ""}
      ${p.trace_code ? `<div class="kv"><span>Mã truy xuất nguồn gốc</span><b>${esc(p.trace_code)}</b></div>` : ""}
      ${p.origin ? `<div class="kv"><span>Xuất xứ</span><b>${esc(p.origin)}</b></div>` : ""}
      <div class="kv"><span>Hóa đơn VAT</span><b>${p.has_vat ? "Người bán tự xuất hóa đơn điện tử" : "Không"}</b></div>
      ${p.home_visit ? '<div class="notice info small">Dịch vụ tại nhà: nhân viên y tế có chứng chỉ hành nghề đến địa chỉ bạn cung cấp khi đặt lịch. Địa chỉ chỉ người cung cấp dịch vụ của đơn này thấy.</div>' : ""}
      ${p.category === "HEALTH" ? '<div class="notice critical small">Trường hợp cấp cứu hãy gọi <a href="tel:115"><b>115</b></a>.</div>' : ""}
      ${mine ? "" : buy}
    </div>
    <div class="card"><h3>${m.verified ? "✔ " : ""}${esc(m.business_name)}</h3>
      <div class="kv"><span>Loại hình</span><b>${esc(m.kind_label)}</b></div>
      <div class="kv"><span>${m.kind === "HOUSEHOLD" ? "Số GCN đăng ký hộ kinh doanh" : "Mã số doanh nghiệp"}</span><b>${esc(m.registration_no)}</b></div>
      <div class="kv"><span>Mã số thuế</span><b>${esc(m.tax_code)}</b></div>
      <div class="kv"><span>Địa bàn</span><b>📍 ${esc(m.geo_label)}</b></div>
      ${m.licenses.map((l) => `<div class="kv"><span>${esc(l.label)}</span><b>${esc(l.number)}${l.issuer ? ` · ${esc(l.issuer)}` : ""}</b></div>`).join("")}
      <div class="kv"><span>Giao hàng</span><b>Trong nước ${vnd(m.ship_fee_domestic)}${m.ships_international ? ` · Quốc tế ${vnd(m.ship_fee_international)}` : ""}</b></div>
      <div class="row">${mine ? "" : `<button class="btn sm ghost" data-action="dm" data-user="${esc(p.seller_user_id)}">💬 Nhắn người bán</button>`}<a class="btn sm ghost" href="#/shop?merchant_id=${esc(m.id)}">Xem gian hàng</a></div>
      ${RULE_NOTICE}</div>`);
}

async function viewCart() {
  if (!state.me) return needLogin();
  const meta = await getShopMeta();
  const items = cart();
  const details = await Promise.all(items.map((i) => api(`/api/shop/products/${encodeURIComponent(i.product_id)}`).catch(() => null)));
  const lines = items.map((i, k) => ({ ...i, p: details[k] })).filter((l) => l.p && l.p.status === "ACTIVE");
  if (lines.length !== items.length) saveCart(lines.map(({ p, ...i }) => i));
  if (!lines.length) return render('<div class="card"><h2>Giỏ hàng trống</h2><a class="btn" href="#/shop">Vào Chợ</a></div>');
  const groups = Object.values(Object.groupBy ? Object.groupBy(lines, (l) => l.p.merchant.id) : lines.reduce((g, l) => ((g[l.p.merchant.id] ??= []).push(l), g), {}));
  const needAddress = lines.some((l) => l.p.kind === "GOODS" || l.p.home_visit);
  const needBooking = lines.some((l) => l.p.booking);
  const anyVat = lines.some((l) => l.p.merchant.vat_invoice);
  const intl = groups.every((g) => g[0].p.merchant.ships_international || !g.some((l) => l.p.kind === "GOODS"));
  const wallet = await api("/api/wallet");
  const sub = lines.reduce((s, l) => s + big(l.p.price) * BigInt(l.qty), 0n);
  const quote = await api(`/api/loyalty/quote?subtotal=${sub}`);
  const ship = groups.reduce((s, g) => s + (g.some((l) => l.p.kind === "GOODS") ? big(g[0].p.merchant.ship_fee_domestic) : 0n), 0n);
  render(`<h2>Giỏ hàng</h2>
    ${groups
      .map(
        (g) => `<div class="card"><b>🏪 ${esc(g[0].p.merchant.business_name)}</b>
        ${g.map((l) => `<div class="kv"><span><a href="#/product/${esc(l.p.id)}">${esc(l.p.title)}</a> × ${esc(l.qty)}</span><b>${vnd(big(l.p.price) * BigInt(l.qty))} <button class="btn sm ghost" data-action="cart-del" data-id="${esc(l.p.id)}">✕</button></b></div>`).join("")}</div>`,
      )
      .join("")}
    <div class="card"><form data-form="checkout">
      ${needAddress ? `<h3>${lines.some((l) => l.p.kind === "GOODS") ? "Giao hàng" : "Địa chỉ thực hiện dịch vụ"}</h3>
        <div class="grid">
          <div class="field"><label>Người nhận</label><input name="name" required maxlength="120" value="${esc(state.me.full_name)}" /></div>
          <div class="field"><label>Số điện thoại nhận hàng</label><input name="phone" required maxlength="20" /></div>
          <div class="field"><label>Địa chỉ đầy đủ</label><input name="address" required maxlength="300" /></div>
          <div class="field"><label>Hình thức</label><select name="ship_method"><option value="DOMESTIC">Trong nước</option>${intl ? '<option value="INTERNATIONAL">Quốc tế</option>' : ""}</select></div>
          <div class="field"><label>Quốc gia (giao quốc tế)</label><input name="country" maxlength="60" /></div>
        </div>
        <p class="small muted">Địa chỉ & số điện thoại chỉ người bán của đơn này, đơn vị vận chuyển và sàn được xem.</p>` : ""}
      ${needBooking ? `<div class="field"><label>Thời gian hẹn</label><input name="appointment_at" type="datetime-local" required /></div>` : ""}
      ${anyVat ? `<details><summary>Yêu cầu xuất hóa đơn VAT</summary><div class="grid">
          <div class="field"><label>Tên đơn vị</label><input name="vat_company" maxlength="200" /></div>
          <div class="field"><label>Mã số thuế</label><input name="vat_tax_code" maxlength="14" /></div>
          <div class="field"><label>Địa chỉ trên hóa đơn</label><input name="vat_address" maxlength="300" /></div>
          <div class="field"><label>Email nhận hóa đơn</label><input name="vat_email" type="email" maxlength="120" /></div></div></details>` : ""}
      <div class="field"><label>Ghi chú cho người bán</label><input name="note" maxlength="500" /></div>
      <div class="kv"><span>Tiền hàng</span><b>${vnd(sub)}</b></div>
      <div class="kv"><span>Phí giao hàng (trong nước)</span><b>${vnd(ship)}</b></div>
      <div class="kv"><span>Tổng thanh toán</span><b class="big">${vnd(sub + ship)}</b></div>
      ${big(quote.max_points) > 0n ? `<label class="checkbox"><input type="checkbox" name="use_points" value="${esc(quote.max_points)}" checked /> Dùng ${num(quote.max_points)} điểm TVP, giảm ${vnd(big(quote.max_points) * big(quote.point_value_vnd))}</label>` : ""}
      <div class="kv"><span>Số dư ví</span><b>${vnd(wallet.available)}</b></div>
      ${big(wallet.available) < sub + ship ? '<div class="notice">Số dư ví chưa đủ. <a href="#/portfolio">Nạp tiền vào ví</a> (chuyển khoản VietQR) rồi quay lại.</div>' : ""}
      <button class="btn gold block">Thanh toán từ ví (sàn tạm giữ tiền)</button></form></div>`);
}

async function viewOrders(as) {
  if (!state.me) return needLogin();
  const list = await api(`/api/shop/orders?as=${as}`);
  const meta = await getShopMeta();
  const b = (act, id, label, cls = "ghost") => `<button class="btn sm ${cls}" data-action="order-${act}" data-id="${esc(id)}">${label}</button>`;
  render(`<h2>Đơn hàng</h2><div class="tabs"><a class="tab ${as === "buyer" ? "active" : ""}" href="#/orders/buyer">Tôi mua</a><a class="tab ${as === "merchant" ? "active" : ""}" href="#/orders/merchant">Tôi bán</a></div>
    ${
      list
        .map(
          (o) => `<div class="card"><div class="row"><b>${esc(o.code)}</b>${pill(ORDER_PILL[o.status], ORDER_ST[o.status])}<span class="small muted">${esc(date(o.created_at))}</span></div>
          <div class="small">${as === "buyer" ? `🏪 ${esc(o.merchant_name)}` : `Khách: ${esc(o.buyer_name)}`}</div>
          ${o.items.map((i) => `<div class="kv"><span>${esc(i.title)} × ${esc(i.qty)}</span><b>${vnd(big(i.price) * big(i.qty))}</b></div>`).join("")}
          <div class="kv"><span>Phí giao hàng</span><b>${vnd(o.shipping_fee)}</b></div><div class="kv"><span>Tổng</span><b>${vnd(o.total)}</b></div>
          ${big(o.points_discount) > 0n ? `<div class="kv"><span>${as === "buyer" ? "Giảm bằng điểm TVP" : "Khách dùng điểm TVP (sàn chịu)"}</span><b>−${vnd(o.points_discount)}</b></div>` : ""}
          ${as === "merchant" ? `<div class="kv"><span>Phí sàn</span><b>${vnd(o.platform_fee)}</b></div>` : ""}
          ${o.appointment_at ? `<div class="kv"><span>Lịch hẹn</span><b>${esc(new Date(o.appointment_at).toLocaleString("vi-VN"))}</b></div>` : ""}
          ${o.recipient?.address ? `<div class="kv"><span>Giao tới</span><b>${esc(o.recipient.name)} · ${esc(o.recipient.phone)} · ${esc(o.recipient.address)}${o.ship_method === "INTERNATIONAL" ? ` · ${esc(o.recipient.country)}` : ""}</b></div>` : ""}
          ${o.carrier_label ? `<div class="kv"><span>Vận chuyển</span><b>${esc(o.carrier_label)} ${esc(o.tracking_no || "")}</b></div>` : ""}
          ${o.vat_request ? `<div class="kv"><span>Yêu cầu hóa đơn VAT</span><b>${esc(o.vat_request.company)} · MST ${esc(o.vat_request.tax_code)}${as === "merchant" ? ` · ${esc(o.vat_request.address)} · ${esc(o.vat_request.email)}` : ""}</b></div>` : ""}
          ${o.invoice_no ? `<div class="kv"><span>Hóa đơn</span><b>Số ${esc(o.invoice_no)}${o.invoice_lookup ? ` · mã tra cứu ${esc(o.invoice_lookup)}` : ""}</b></div>` : ""}
          ${o.note ? `<div class="small muted">Ghi chú: ${esc(o.note)}</div>` : ""}
          ${o.dispute_reason ? `<div class="notice small">Khiếu nại: ${esc(o.dispute_reason)}</div>` : ""}
          <div class="row">
            ${as === "merchant" && o.status === "PAID" ? `<form data-form="order-ship" data-id="${esc(o.id)}" class="row">${o.ship_method !== "NONE" ? `<select name="carrier">${Object.entries(meta.carriers[o.ship_method]).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join("")}</select><input name="tracking_no" placeholder="Mã vận đơn" maxlength="60" />` : ""}<button class="btn sm">${o.ship_method === "NONE" ? "Xác nhận dịch vụ / lịch hẹn" : "Đã giao cho vận chuyển"}</button></form>` : ""}
            ${as === "merchant" && ["PAID", "SHIPPED", "COMPLETED"].includes(o.status) && !o.invoice_no ? b("invoice", o.id, "Nhập số hóa đơn đã xuất") : ""}
            ${as === "buyer" && o.status === "SHIPPED" ? b("confirm", o.id, "Đã nhận hàng / dịch vụ", "") + b("dispute", o.id, "Khiếu nại", "danger") : ""}
            ${o.status === "PAID" ? b("cancel", o.id, "Hủy đơn", "danger") : ""}
            <button class="btn sm ghost" data-action="dm" data-user="${esc(as === "buyer" ? o.seller_user_id : o.buyer_id)}">💬 Nhắn tin</button>
          </div></div>`,
        )
        .join("") || '<div class="card muted">Chưa có đơn hàng.</div>'
    }
    <p class="small muted">Tiền được sàn tạm giữ cho tới khi người mua bấm “Đã nhận”. Quá 10 ngày kể từ khi giao mà không xác nhận hoặc khiếu nại, tiền tự chuyển cho người bán.</p>`);
}

async function viewMerchant() {
  if (!state.me) return needLogin();
  const meta = await getShopMeta();
  const r = await api("/api/shop/merchant/me");
  const m = r.merchant;
  const MST = { PENDING: "Chờ sàn xác minh", VERIFIED: "Đã xác minh", REJECTED: "Chưa đạt" };
  const lic = (i) => `<div class="row"><select name="lic_kind_${i}"><option value="">— Giấy phép ngành (nếu có) —</option>${Object.entries(meta.license_kinds).map(([k, l]) => `<option value="${k}" ${m?.licenses[i]?.kind === k ? "selected" : ""}>${esc(l)}</option>`).join("")}</select><input name="lic_no_${i}" placeholder="Số giấy phép" value="${esc(m?.licenses[i]?.number ?? "")}" /><input name="lic_issuer_${i}" placeholder="Cơ quan cấp" value="${esc(m?.licenses[i]?.issuer ?? "")}" /></div>`;
  const subOpts = Object.entries(meta.categories)
    .map(([ck, c]) => `<optgroup label="${esc(c.icon)} ${esc(c.label)}">${Object.entries(c.subs).map(([sk, d]) => `<option value="${ck}:${sk}">${esc(d.label)}${d.approval ? " (cần sàn duyệt)" : ""}</option>`).join("")}</optgroup>`)
    .join("");
  render(`<h2>Bán hàng trên TokenVN</h2>
    ${state.me.kyc_status !== "VERIFIED" ? '<div class="notice">Bạn cần hoàn tất eKYC ở mục Tài khoản trước.</div>' : ""}
    ${m ? `<div class="card"><div class="row"><h3>${esc(m.business_name)}</h3>${pill(m.status === "VERIFIED" ? "ACTIVE" : m.status === "REJECTED" ? "HALTED_PLANNING" : "PENDING_REVIEW", MST[m.status])}</div>${m.review_note ? `<div class="small">Ghi chú của sàn: ${esc(m.review_note)}</div>` : ""}
      <div class="row"><a class="btn sm ghost" href="#/orders/merchant">📦 Đơn bán</a><a class="btn sm ghost" href="#/shop?merchant_id=${esc(m.id)}">Xem gian hàng</a></div></div>` : ""}
    ${
      m?.status === "VERIFIED"
        ? `<div class="card"><h3>Đăng sản phẩm / dịch vụ</h3><form data-form="product">
        <div class="field"><label>Ngành hàng</label><select name="catsub">${subOpts}</select></div>
        <div class="field"><label>Tên sản phẩm / dịch vụ</label><input name="title" required maxlength="200" /></div>
        <div class="field"><label>Mô tả</label><textarea name="description" maxlength="5000"></textarea></div>
        <div class="grid">
          <div class="field"><label>Giá (đ)</label><input name="price" type="number" min="0" required /></div>
          <div class="field"><label>Đơn vị</label><input name="unit" maxlength="20" placeholder="cái, hộp, khóa, lượt…" /></div>
          <div class="field"><label>Tồn kho (hàng hóa)</label><input name="stock" type="number" min="0" value="0" /></div>
          <div class="field"><label>Số chứng nhận (ATTP / công bố / lưu hành)</label><input name="cert_no" maxlength="80" /></div>
          <div class="field"><label>Cơ quan cấp</label><input name="cert_issuer" maxlength="120" /></div>
          <div class="field"><label>Mã truy xuất nguồn gốc</label><input name="trace_code" maxlength="120" /></div>
          <div class="field"><label>Xuất xứ (tỉnh / quốc gia)</label><input name="origin" maxlength="120" /></div>
        </div>
        ${m.vat_invoice ? '<label class="checkbox"><input type="checkbox" name="has_vat" checked /> Tự xuất hóa đơn VAT cho sản phẩm này</label>' : ""}
        <label class="checkbox"><input type="checkbox" name="otc_confirm" /> (Thuốc tây) Tôi xác nhận đây là thuốc không kê đơn</label>
        <div class="field"><label>Ảnh JPEG/PNG hoặc video MP4/WebM, tối đa 8 tệp</label><input name="files" type="file" multiple accept="image/jpeg,image/png,video/mp4,video/webm" /></div>
        <p class="small muted">Không ghi số điện thoại, Zalo, địa chỉ cụ thể trong tên/mô tả. Ngành dược, y tế, bảo hiểm cần sàn duyệt trước khi hiển thị.</p>
        <button class="btn gold">Đăng bán</button></form></div>`
        : ""
    }
    ${r.products.length ? `<div class="card"><h3>Sản phẩm của tôi</h3>${r.products.map((p) => `<div class="kv"><span><a href="#/product/${esc(p.id)}">${esc(p.title)}</a> <span class="small muted">${esc(p.subcategory_label)}</span></span><b>${pill(p.status === "ACTIVE" ? "ACTIVE" : p.status === "PENDING" ? "PENDING_REVIEW" : "DELISTED", { ACTIVE: "Đang bán", PENDING: "Chờ duyệt", REJECTED: "Bị từ chối", HIDDEN: "Đang ẩn" }[p.status])} ${p.status === "ACTIVE" ? `<button class="btn sm ghost" data-action="prod-hide" data-id="${esc(p.id)}">Ẩn</button>` : p.status === "HIDDEN" ? `<button class="btn sm ghost" data-action="prod-show" data-id="${esc(p.id)}">Mở bán</button>` : ""}</b></div>`).join("")}</div>` : ""}
    <div class="card"><h3>${m ? "Cập nhật hồ sơ người bán (sàn sẽ xác minh lại)" : "Đăng ký người bán"}</h3>
      <p class="small muted">Bắt buộc là hộ kinh doanh hoặc doanh nghiệp. Cửa hàng tự xuất hóa đơn điện tử (VNPT, Viettel, MISA…) hãy đánh dấu để khách lọc được “có hóa đơn VAT”.</p>
      <form data-form="merchant">
        <div class="grid">
          <div class="field"><label>Loại hình</label><select name="kind"><option value="HOUSEHOLD" ${m?.kind === "HOUSEHOLD" ? "selected" : ""}>Hộ kinh doanh</option><option value="COMPANY" ${m?.kind === "COMPANY" ? "selected" : ""}>Doanh nghiệp</option></select></div>
          <div class="field"><label>Tên hộ kinh doanh / doanh nghiệp</label><input name="business_name" required maxlength="150" value="${esc(m?.business_name ?? "")}" /></div>
          <div class="field"><label>Số GCN đăng ký hộ KD / mã số DN</label><input name="registration_no" required maxlength="50" value="${esc(m?.registration_no ?? "")}" /></div>
          <div class="field"><label>Mã số thuế</label><input name="tax_code" required maxlength="14" value="${esc(m?.tax_code ?? "")}" /></div>
          <div class="field"><label>Tỉnh / thành phố</label><input name="province" list="prov-list2" required value="${esc(m?.geo_label?.split(", ").at(-1) ?? "")}" /><datalist id="prov-list2">${state.meta.provinces.map((p) => `<option value="${esc(p)}"></option>`).join("")}</datalist></div>
          <div class="field"><label>Xã / phường</label><input name="ward" required value="${esc(m?.geo_label?.split(", ")[0] ?? "")}" /></div>
          <div class="field"><label>Phí giao trong nước (đ/đơn)</label><input name="ship_fee_domestic" type="number" min="0" value="${esc(m?.ship_fee_domestic ?? 30000)}" /></div>
          <div class="field"><label>Phí giao quốc tế (đ/đơn)</label><input name="ship_fee_international" type="number" min="0" value="${esc(m?.ship_fee_international ?? 0)}" /></div>
          <div class="field"><label>Đơn vị hóa đơn điện tử</label><input name="einvoice_provider" maxlength="80" value="${esc(m?.einvoice_provider ?? "")}" placeholder="vd: VNPT, Viettel, MISA" /></div>
        </div>
        <div class="field"><label>Vị trí gần đúng (lọc theo bán kính)</label><div class="row"><input name="lat" type="number" step="0.01" placeholder="Vĩ độ" /><input name="lng" type="number" step="0.01" placeholder="Kinh độ" /><button type="button" class="btn sm ghost" data-action="fill-pos">📍 Lấy vị trí</button></div></div>
        <label class="checkbox"><input type="checkbox" name="vat_invoice" ${m?.vat_invoice ? "checked" : ""} /> Tự xuất hóa đơn VAT (hóa đơn điện tử)</label>
        <label class="checkbox"><input type="checkbox" name="ships_international" ${m?.ships_international ? "checked" : ""} /> Nhận giao hàng quốc tế</label>
        <h3>Giấy phép ngành có điều kiện</h3>${lic(0)}${lic(1)}${lic(2)}
        <button class="btn">${m ? "Gửi cập nhật" : "Gửi hồ sơ người bán"}</button></form></div>
    <div class="card"><h3>Chưa có hộ kinh doanh? Sàn hỗ trợ đăng ký</h3>
      <p class="small muted">Sàn liên kết đơn vị dịch vụ làm thủ tục đăng ký hộ kinh doanh tại UBND cấp xã. Gửi thông tin, sàn sẽ liên hệ qua thông báo/tin nhắn trên ứng dụng để báo phí và hồ sơ cần chuẩn bị.</p>
      ${r.hkd_requests.map((x) => `<div class="kv"><span>${esc(x.data.business_name)} · ${esc(date(x.created_at))}</span><b>${x.status === "DONE" ? "Đã xong" : "Đang xử lý"}</b></div>`).join("")}
      <form data-form="hkd"><div class="grid">
        <div class="field"><label>Họ tên chủ hộ</label><input name="owner_name" required maxlength="120" value="${esc(state.me.full_name)}" /></div>
        <div class="field"><label>Tên hộ kinh doanh dự kiến</label><input name="business_name" required maxlength="150" /></div>
        <div class="field"><label>Ngành nghề</label><input name="business_line" required maxlength="300" placeholder="vd: bán lẻ quần áo, giày dép" /></div>
        <div class="field"><label>Vốn kinh doanh</label><input name="capital" maxlength="40" /></div>
        <div class="field"><label>Tỉnh / thành phố</label><input name="province" required list="prov-list2" /></div>
        <div class="field"><label>Xã / phường</label><input name="ward" required /></div></div>
        <div class="field"><label>Ghi chú</label><input name="note" maxlength="500" /></div>
        <button class="btn ghost">Gửi yêu cầu đăng ký hộ kinh doanh</button></form></div>`);
}

// ---------- xử lý sự kiện ----------
const forms = {
  async "admin-login"(f) {
    const r = await api("/api/auth/login", { method: "POST", body: { email: f.email.value, password: f.password.value, otp: f.otp.value.trim() } });
    setToken(r.token);
    await refreshMe();
    location.hash = "#/admin";
    router();
  },
  async "totp-enable"(f) {
    const r = await api("/api/admin-auth/2fa/enable", { method: "POST", body: { code: f.code.value.trim() } });
    setToken(r.token);
    await refreshMe();
    toast("Đã bật xác thực 2 lớp");
    router();
  },
  async "tvp-adjust"(f) {
    await api("/api/admin/loyalty/adjust", { method: "POST", body: { email: f.email.value.trim(), delta: f.delta.value.trim(), note: f.note.value.trim() } });
    toast("Đã điều chỉnh điểm");
    router();
  },
  async "shop-search"(f) {
    const cur = new URLSearchParams(location.hash.split("?")[1] || "");
    const next = new URLSearchParams();
    for (const k of ["category", "merchant_id"]) if (cur.get(k)) next.set(k, cur.get(k));
    for (const k of ["q", "subcategory", "province", "ward", "price_min", "price_max", "merchant_kind", "radius_km"]) {
      const v = f[k]?.value.trim();
      if (v) next.set(k, v);
    }
    for (const k of ["vat", "cert", "trace"]) if (f[k].checked) next.set(k, "1");
    if (next.get("radius_km")) {
      const pos = f.lat.value ? { lat: f.lat.value, lng: f.lng.value } : await myPosition();
      next.set("lat", pos.lat);
      next.set("lng", pos.lng);
    }
    location.hash = `#/shop?${next}`;
  },
  async checkout(f) {
    const v = (k) => f[k]?.value.trim() ?? "";
    const body = {
      items: cart().map((i) => ({ product_id: i.product_id, qty: i.qty })),
      ship_method: v("ship_method") || "DOMESTIC",
      recipient: { name: v("name"), phone: v("phone"), address: v("address"), country: v("country") },
      appointment_at: v("appointment_at") ? new Date(v("appointment_at")).toISOString() : undefined,
      vat_request: v("vat_tax_code") ? { company: v("vat_company"), tax_code: v("vat_tax_code"), address: v("vat_address"), email: v("vat_email") } : undefined,
      note: v("note"),
      use_points: f.use_points?.checked ? f.use_points.value : undefined,
    };
    const r = await api("/api/shop/checkout", { method: "POST", body });
    saveCart([]);
    toast(`Đã thanh toán ${r.orders.length} đơn hàng (${num(r.paid)} đ${big(r.points_used) > 0n ? `, dùng ${num(r.points_used)} điểm TVP` : ""}). Sàn đang tạm giữ tiền.`);
    location.hash = "#/orders/buyer";
  },
  async "order-ship"(f) {
    await api(`/api/shop/orders/${encodeURIComponent(f.dataset.id)}/ship`, { method: "POST", body: { carrier: f.carrier?.value, tracking_no: f.tracking_no?.value.trim() } });
    router();
  },
  async merchant(f) {
    const licenses = [0, 1, 2].map((i) => ({ kind: f[`lic_kind_${i}`].value, number: f[`lic_no_${i}`].value.trim(), issuer: f[`lic_issuer_${i}`].value.trim() })).filter((l) => l.kind && l.number);
    const v = (k) => f[k].value.trim();
    await api("/api/shop/merchant", {
      method: "POST",
      body: {
        kind: v("kind"), business_name: v("business_name"), registration_no: v("registration_no"), tax_code: v("tax_code"),
        province: v("province"), ward: v("ward"), lat: v("lat"), lng: v("lng"),
        ship_fee_domestic: v("ship_fee_domestic") || "0", ship_fee_international: v("ship_fee_international") || "0",
        einvoice_provider: v("einvoice_provider"), vat_invoice: f.vat_invoice.checked, ships_international: f.ships_international.checked, licenses,
      },
    });
    toast("Đã gửi hồ sơ, chờ sàn xác minh");
    router();
  },
  async product(f) {
    const [category, subcategory] = f.catsub.value.split(":");
    const files = [...f.files.files];
    if (files.length > 8) throw new Error("Tối đa 8 tệp");
    const media_ids = [];
    for (const [i, file] of files.entries()) {
      toast(`Đang tải lên tệp ${i + 1}/${files.length}…`);
      media_ids.push(await uploadFile(file));
    }
    const v = (k) => f[k].value.trim();
    const r = await api("/api/shop/products", {
      method: "POST",
      body: {
        category, subcategory, title: v("title"), description: v("description"), price: v("price") || "0", unit: v("unit"), stock: v("stock") || "0",
        cert_no: v("cert_no"), cert_issuer: v("cert_issuer"), trace_code: v("trace_code"), origin: v("origin"),
        has_vat: f.has_vat?.checked === true, otc_confirm: f.otc_confirm.checked, media_ids,
      },
    });
    toast(r.status === "PENDING" ? "Đã gửi, chờ sàn duyệt" : "Đã đăng bán");
    router();
  },
  async hkd(f) {
    const v = (k) => f[k].value.trim();
    await api("/api/shop/hkd-requests", { method: "POST", body: { owner_name: v("owner_name"), business_name: v("business_name"), business_line: v("business_line"), capital: v("capital"), province: v("province"), ward: v("ward"), note: v("note") } });
    toast("Đã gửi yêu cầu. Sàn sẽ liên hệ qua thông báo trên ứng dụng.");
    router();
  },
  async "live-create"(f) {
    const r = await api("/api/live", { method: "POST", body: { kind: f.kind.value, asset_id: f.asset_id.value, title: f.title.value } });
    location.hash = `#/live/${r.id}`;
  },
  async "live-chat"(f) {
    const text = f.body.value.trim();
    if (!text || !state.live) return;
    await state.live.post("chat", { body: text });
    f.body.value = "";
  },
  async post(f) {
    const files = [...f.files.files];
    if (files.length > 6) throw new Error("Tối đa 6 ảnh/video mỗi bài");
    const media_ids = [];
    for (const [i, file] of files.entries()) {
      toast(`Đang tải lên tệp ${i + 1}/${files.length}…`);
      media_ids.push(await uploadFile(file));
    }
    await api("/api/posts", { method: "POST", body: { asset_id: f.asset_id.value, body: f.body.value, media_ids } });
    toast("Đã đăng bài");
    router();
  },
  async msg(f) {
    const text = f.body.value.trim();
    if (!text) return;
    await api(`/api/conversations/${encodeURIComponent(f.dataset.id)}/messages`, { method: "POST", body: { body: text } });
    f.body.value = "";
    await state.chatPoll?.();
    const box = document.getElementById("chat-box");
    if (box) box.scrollTop = box.scrollHeight;
  },
  async order(f) {
    const body = { asset_id: ts.form.assetId, side: ts.side, type: ts.type, quantity: f.qty.value.trim() };
    if (ts.type !== "MARKET") body.price = f.price.value.trim();
    if (ts.type === "STOP_LIMIT") body.stop_price = f.stop_price.value.trim();
    const o = await api("/api/exchange/orders", { method: "POST", body });
    const msg = { FILLED: "Lệnh đã khớp toàn bộ", PARTIAL: "Lệnh khớp một phần, phần còn lại chờ khớp", OPEN: "Đã đặt lệnh, đang chờ khớp", PENDING_TRIGGER: "Lệnh điều kiện đang chờ kích hoạt", CANCELLED: "Lệnh MP: không còn thanh khoản, phần chưa khớp đã hủy" }[o.status];
    toast(`${msg} (${num(o.filled_quantity)}/${num(o.quantity)})`);
    f.qty.value = "";
    await ts.reloadMine();
  },
  async alert(f) {
    await api("/api/alerts", { method: "POST", body: { asset_id: ts.form.assetId, direction: f.direction.value, price: f.price.value.trim() } });
    toast("Đã tạo cảnh báo giá");
    await ts.reloadMine();
  },
  async deposit(f) {
    const r = await api("/api/wallet/deposit", { method: "POST", body: { amount: f.amount.value.trim() } });
    closeModal();
    location.hash = `#/pay/${r.transaction_id}`;
  },
  async withdraw(f) {
    await api("/api/wallet/withdraw", { method: "POST", body: { amount: f.amount.value.trim() } });
    closeModal();
    toast("Đã gửi yêu cầu rút tiền. Tiền về tài khoản chính chủ sau khi ngân hàng duyệt chi.");
    router();
  },
  async search(f) {
    const cur = new URLSearchParams(location.hash.split("?")[1] || "");
    const next = new URLSearchParams();
    if (cur.get("type")) next.set("type", cur.get("type"));
    for (const k of ["q", "province", "ward", "price_min", "price_max", "valuation_min", "valuation_max", "radius_km"]) {
      const v = f[k]?.value.trim();
      if (v) next.set(k, v);
    }
    if (next.get("radius_km")) {
      const pos = f.lat.value ? { lat: f.lat.value, lng: f.lng.value } : await myPosition();
      next.set("lat", pos.lat);
      next.set("lng", pos.lng);
    }
    location.hash = `#/market?${next}`;
  },
  async login(f) {
    const r = await api("/api/auth/login", { method: "POST", body: { email: f.email.value, password: f.password.value } });
    setToken(r.token);
    await refreshMe();
    toast(`Xin chào ${r.user.full_name}`);
    location.hash = "#/";
  },
  async register(f) {
    const r = await api("/api/auth/register", {
      method: "POST",
      body: { full_name: f.full_name.value, email: f.email.value, phone: f.phone.value, password: f.password.value, role: f.role.value, ref_code: f.ref_code.value.trim() },
    });
    setToken(r.token);
    await refreshMe();
    toast("Đăng ký thành công. Hãy hoàn tất eKYC.");
    router();
  },
  async kyc(f) {
    await api("/api/me/kyc", { method: "POST", body: { cccd_number: f.cccd_number.value, bank_name: f.bank_name.value, bank_account_number: f.bank_account_number.value } });
    await refreshMe();
    toast("Đã gửi hồ sơ eKYC, vui lòng chờ duyệt.");
    router();
  },
  async "buy-primary"(f) {
    const r = await api("/api/orders/create", {
      method: "POST",
      body: { asset_id: currentAsset.id, token_amount: f.qty.value, from_wallet: !!f.from_wallet?.checked },
    });
    if (r.paid_from_wallet) {
      closeModal();
      toast("Đã mua bằng số dư ví. Token chờ hoàn tất gọi vốn.");
      location.hash = "#/portfolio";
      return;
    }
    location.hash = `#/pay/${r.transaction_id}`;
  },
  async proposal(f) {
    const type = f.proposal_type.value;
    await api(`/api/assets/${currentAsset.id}/proposals`, {
      method: "POST",
      body: {
        proposal_type: type,
        title: f.title.value,
        description: f.description.value,
        reward_bps: Math.round(Number(f.reward_pct.value) * 100),
        proposed_price: f.proposed_price.value || undefined,
        voting_days: Number(f.voting_days.value),
      },
    });
    toast("Đã tạo đề xuất");
    router();
  },
  async "list-asset"(f) {
    const type = f.asset_type.value;
    const t = state.meta.asset_types[type];
    const metadata = {};
    for (const fl of t.fields) metadata[fl.key] = f[`m_${fl.key}`].value;
    const documents = t.requiredDocs
      .map((_d, i) => ({ doc_type: "REQUIRED", title: f[`doc_title_${i}`].value, url: f[`doc_url_${i}`].value.trim(), sha256: f[`doc_sha_${i}`].value.trim() || undefined }))
      .filter((d) => d.url);
    const a = await api("/api/assets", {
      method: "POST",
      body: {
        asset_type: type,
        title: f.title.value,
        description: f.description.value,
        location: f.location.value,
        province: f.province.value.trim(),
        district: f.district.value.trim(),
        ward: f.ward.value.trim(),
        lat: f.lat.value,
        lng: f.lng.value,
        valuation_amount: f.valuation_amount.value,
        token_price: f.token_price.value,
        soft_cap_bps: Math.round(Number(f.soft_cap_pct.value) * 100),
        monthly_rent_commitment: f.monthly_rent_commitment.value || "0",
        is_sale_leaseback: f.is_sale_leaseback.checked,
        tags: f.tags.value.split(",").map((s) => s.trim()).filter(Boolean),
        metadata,
        documents,
      },
    });
    toast(`Đã gửi hồ sơ ${a.asset_code}, chờ thẩm định.`);
    location.hash = `#/asset/${a.id}`;
  },
  async spv(f) {
    await api("/api/admin/spv", { method: "POST", body: Object.fromEntries(new FormData(f)) });
    toast("Đã tạo SPV");
    router();
  },
  async approve(f) {
    await api(`/api/admin/assets/${f.id.value}/approve`, { method: "POST", body: { spv_id: f.spv_id.value } });
    closeModal();
    toast("Đã mở gọi vốn");
    router();
  },
  async rent(f, submitter) {
    const body = { gross_amount: f.gross.value, period: f.period.value, from_reserve: f.from_reserve.checked };
    if (submitter?.value === "preview") {
      const r = await api(`/api/admin/assets/${f.id.value}/rent/preview`, { method: "POST", body });
      document.getElementById("preview").innerHTML = `
        <div class="kv"><span>Doanh thu kỳ</span><b>${vnd(r.gross)}</b></div>
        <div class="kv"><span>Phí quản lý sàn</span><b>${vnd(r.platformFee)}</b></div>
        <div class="kv"><span>Thưởng người vận hành</span><b>${vnd(r.operatorReward)}</b></div>
        <div class="kv"><span>Lợi nhuận phân phối</span><b>${vnd(r.netDistributableAmount)}</b></div>
        <div class="kv"><span>Phần lẻ chưa chia</span><b>${vnd(r.dust)}</b></div>${previewTable(r.lines, "net")}`;
      return;
    }
    await api(`/api/admin/assets/${f.id.value}/rent/distribute`, { method: "POST", body });
    closeModal();
    toast("Đã chia cổ tức & tạo bảng kê chi");
    router();
  },
  async exit(f, submitter) {
    const body = { final_sale_price: f.price.value };
    if (submitter?.value === "preview") {
      const r = await api(`/api/admin/assets/${f.id.value}/exit/preview`, { method: "POST", body });
      document.getElementById("preview").innerHTML = `<div class="notice info">Kịch bản: <b>${esc({ DRAG_ALONG_PROFIT: "Drag-Along – bán lãi, chia theo tỷ lệ", DRAG_ALONG_LOSS: "Drag-Along – bán lỗ, ưu tiên mệnh giá gốc cho cổ đông nhỏ", VOTED_PRO_RATA: "Đã biểu quyết > 75%, chia theo tỷ lệ" }[r.mode])}</b></div>${previewTable(r.lines)}`;
      return;
    }
    if (!confirm("Tất toán sẽ hủy niêm yết tài sản và không thể hoàn tác. Tiếp tục?")) return;
    await api(`/api/admin/assets/${f.id.value}/exit/execute`, { method: "POST", body });
    closeModal();
    toast("Đã tất toán & tạo bảng kê chi");
    router();
  },
  async halt(f) {
    await api(`/api/admin/assets/${f.id.value}/halt`, { method: "POST", body: { notice_url: f.notice_url.value } });
    closeModal();
    toast("Đã tạm ngừng giao dịch & gửi thông báo khẩn");
    router();
  },
  async reject(f) {
    await api(`/api/admin/assets/${f.id.value}/reject`, { method: "POST", body: { reason: f.reason.value } });
    closeModal();
    router();
  },
};

const actions = {
  "toggle-mode"() {
    state.mode = state.mode === "sell" ? "buy" : "sell";
    localStorage.setItem("tvn_mode", state.mode);
    location.hash = state.mode === "sell" ? "#/seller" : "#/";
    router();
  },
  async "totp-setup"() {
    const r = await api("/api/admin-auth/2fa/setup", { method: "POST", body: {} });
    document.getElementById("totp-box").innerHTML = `<div class="kv"><span>Khóa thiết lập</span><b class="mono">${esc(r.secret.match(/.{1,4}/g).join(" "))}</b></div>
      <div class="row"><a class="btn sm ghost" href="${esc(r.otpauth_url)}">Mở bằng ứng dụng Authenticator (trên điện thoại)</a><button class="btn sm ghost" data-action="copy" data-text="${esc(r.secret)}">📋 Sao chép khóa</button></div>
      <form data-form="totp-enable" class="row"><input name="code" inputmode="numeric" pattern="\\d{6}" maxlength="6" required placeholder="Mã 6 số" /><button class="btn">Xác nhận bật 2FA</button></form>`;
  },
  async copy(el) {
    await navigator.clipboard?.writeText(el.dataset.text).catch(() => {});
    toast("Đã sao chép");
  },
  "add-cart"(el) {
    if (!state.me) {
      location.hash = "#/account";
      return;
    }
    const qty = Math.max(1, Number(document.getElementById("qty")?.value || 1) | 0);
    const c = cart();
    const cur = c.find((i) => i.product_id === el.dataset.id);
    if (cur) cur.qty += qty;
    else c.push({ product_id: el.dataset.id, qty });
    saveCart(c);
    toast("Đã thêm vào giỏ");
    location.hash = "#/cart";
  },
  "cart-del"(el) {
    saveCart(cart().filter((i) => i.product_id !== el.dataset.id));
    router();
  },
  async consult(el) {
    if (!state.me) {
      location.hash = "#/account";
      return;
    }
    const r = await api(`/api/shop/products/${encodeURIComponent(el.dataset.id)}/consult`, { method: "POST", body: {} });
    location.hash = `#/chat/${r.id}`;
  },
  async "order-confirm"(el) {
    if (!confirm("Xác nhận đã nhận đủ hàng / dịch vụ? Tiền sẽ được chuyển cho người bán.")) return;
    await api(`/api/shop/orders/${encodeURIComponent(el.dataset.id)}/confirm`, { method: "POST", body: {} });
    router();
  },
  async "order-cancel"(el) {
    if (!confirm("Hủy đơn này? Tiền sẽ được hoàn về ví người mua.")) return;
    await api(`/api/shop/orders/${encodeURIComponent(el.dataset.id)}/cancel`, { method: "POST", body: {} });
    router();
  },
  async "order-dispute"(el) {
    const reason = prompt("Lý do khiếu nại (sàn sẽ giữ tiền tới khi xử lý xong)");
    if (!reason) return;
    await api(`/api/shop/orders/${encodeURIComponent(el.dataset.id)}/dispute`, { method: "POST", body: { reason } });
    router();
  },
  async "order-invoice"(el) {
    const invoice_no = prompt("Số hóa đơn điện tử đã xuất");
    if (!invoice_no) return;
    const invoice_lookup = prompt("Mã tra cứu hóa đơn (nếu có)") || "";
    await api(`/api/shop/orders/${encodeURIComponent(el.dataset.id)}/invoice`, { method: "POST", body: { invoice_no, invoice_lookup } });
    router();
  },
  async "prod-hide"(el) {
    await api(`/api/shop/products/${encodeURIComponent(el.dataset.id)}/hide`, { method: "POST", body: {} });
    router();
  },
  async "prod-show"(el) {
    await api(`/api/shop/products/${encodeURIComponent(el.dataset.id)}/show`, { method: "POST", body: {} });
    router();
  },
  async "adm-merchant"(el) {
    const ok = el.dataset.ok === "1";
    const note = ok ? "" : prompt("Lý do chưa đạt / giấy tờ cần bổ sung") || "";
    await api(`/api/admin/shop/merchants/${encodeURIComponent(el.dataset.id)}`, { method: "POST", body: { approve: ok, note } });
    router();
  },
  async "adm-product"(el) {
    const ok = el.dataset.ok === "1";
    const note = ok ? "" : prompt("Lý do từ chối") || "";
    await api(`/api/admin/shop/products/${encodeURIComponent(el.dataset.id)}`, { method: "POST", body: { approve: ok, note } });
    router();
  },
  async "adm-dispute"(el) {
    const refund = el.dataset.refund === "1";
    if (!confirm(refund ? "Hoàn tiền cho người mua?" : "Chuyển tiền cho người bán?")) return;
    await api(`/api/admin/shop/orders/${encodeURIComponent(el.dataset.id)}/resolve`, { method: "POST", body: { refund } });
    router();
  },
  async "adm-hkd"(el) {
    await api(`/api/admin/shop/hkd/${encodeURIComponent(el.dataset.id)}/done`, { method: "POST", body: {} });
    router();
  },
  async "start-call"(el) {
    const r = await api(`/api/conversations/${encodeURIComponent(el.dataset.id)}/call`, { method: "POST", body: {} });
    location.hash = `#/live/${r.id}`;
  },
  async "live-role"(el) {
    await state.live.post("role", { peer_id: el.dataset.peer, role: el.dataset.role });
  },
  async "live-raise"() {
    await state.live.post("raise", {});
    toast("Đã gửi yêu cầu lên sóng tới chủ phiên");
  },
  async "live-end"() {
    if (!confirm("Kết thúc phiên cho tất cả mọi người?")) return;
    await api(`/api/live/${encodeURIComponent(state.live.id)}/end`, { method: "POST", body: {} });
  },
  "live-mic"(el) {
    for (const t of state.live.local?.getAudioTracks() ?? []) t.enabled = !t.enabled;
    el.classList.toggle("off");
  },
  "live-cam"(el) {
    for (const t of state.live.local?.getVideoTracks() ?? []) t.enabled = !t.enabled;
    el.classList.toggle("off");
  },
  async "fill-pos"(el) {
    const p = await myPosition();
    const f = el.closest("form");
    f.lat.value = p.lat;
    f.lng.value = p.lng;
    toast("Đã điền vị trí gần đúng (làm tròn ~1 km)");
  },
  async dm(el) {
    if (!state.me) {
      location.hash = "#/account";
      return;
    }
    const r = await api("/api/conversations", { method: "POST", body: { user_id: el.dataset.user, asset_id: el.dataset.asset || undefined } });
    location.hash = `#/chat/${r.id}`;
  },
  async room(el) {
    if (!state.me) {
      location.hash = "#/account";
      return;
    }
    const r = await api(`/api/assets/${encodeURIComponent(el.dataset.asset)}/room`, { method: "POST", body: {} });
    location.hash = `#/chat/${r.id}`;
  },
  async report(el) {
    if (!state.me) {
      location.hash = "#/account";
      return;
    }
    const reason = prompt("Lý do báo cáo (vd: để lại số điện thoại, mời giao dịch ngoài sàn, lừa đảo…)");
    if (reason === null) return;
    await api("/api/reports", { method: "POST", body: { target_type: el.dataset.type, target_id: el.dataset.id, reason } });
    toast("Đã gửi báo cáo tới ban quản trị sàn");
  },
  async "post-del"(el) {
    if (!confirm("Xóa bài viết này?")) return;
    await api(`/api/posts/${encodeURIComponent(el.dataset.id)}/delete`, { method: "POST", body: {} });
    router();
  },
  async "adm-hide"(el) {
    if (!confirm("Ẩn bài viết vi phạm?")) return;
    await api(`/api/admin/posts/${encodeURIComponent(el.dataset.id)}/hide`, { method: "POST", body: {} });
    router();
  },
  async "adm-resolve"(el) {
    await api(`/api/admin/reports/${encodeURIComponent(el.dataset.id)}/resolve`, { method: "POST", body: {} });
    router();
  },
  watch(el) {
    toggleWatch(el.dataset.id);
    el.classList.toggle("on");
  },
  "board-mode"() {
    localStorage.setItem("tvn_board_full", localStorage.getItem("tvn_board_full") === "1" ? "0" : "1");
    router();
  },
  side(el) {
    ts.side = el.dataset.s;
    router();
  },
  otype(el) {
    ts.type = el.dataset.t;
    router();
  },
  async interval(el) {
    ts.interval = el.dataset.i;
    for (const b of document.querySelectorAll("#t-int button")) b.classList.toggle("on", b === el);
    await ts.reloadChart();
  },
  async otab(el) {
    ts.tab = el.dataset.k;
    for (const b of el.parentElement.querySelectorAll(".tab")) b.classList.toggle("active", b === el);
    await ts.reloadMine();
  },
  "pick-price"(el) {
    const f = ts.form?.form;
    if (!f || ts.type === "MARKET") return;
    f.price.value = el.dataset.price;
    ts.form.updateSum();
  },
  step(el) {
    const f = ts.form.form;
    const tick = Number(state.meta.fees.tick_size);
    const v = (Number(f.price.value) || Number(ts.form.m.last)) + Number(el.dataset.d) * tick;
    f.price.value = String(Math.max(tick, Math.round(v / tick) * tick));
    ts.form.updateSum();
  },
  pct(el) {
    const { form, bal, m } = ts.form;
    if (!bal) return toast("Đăng nhập để dùng tính năng này", true);
    const p = Number(el.dataset.p) / 100;
    if (ts.side === "SELL") {
      form.qty.value = String(Math.floor(Number(bal.holding.available_tokens) * p));
    } else {
      const price = ts.type === "MARKET" ? Number(m.ceiling) : Number(form.price.value) || Number(m.last);
      const per = price * (1 + Number(state.meta.fees.trade_fee_bps) / 10000);
      form.qty.value = String(Math.floor((Number(bal.cash.available) * p) / per));
    }
    ts.form.updateSum();
  },
  async "cancel-xorder"(el) {
    await api(`/api/exchange/orders/${el.dataset.id}/cancel`, { method: "POST", body: {} });
    toast("Đã hủy lệnh");
    await ts.reloadMine();
  },
  async "del-alert"(el) {
    await api(`/api/alerts/${el.dataset.id}/delete`, { method: "POST", body: {} });
    await ts.reloadMine();
  },
  deposit() {
    openModal(`<h2>Nạp tiền vào ví</h2><form data-form="deposit">
      <div class="field"><label>Số tiền (VND)</label><input name="amount" inputmode="numeric" value="10000000" required /></div>
      <div class="row">${[5, 10, 50, 100].map((x) => `<button type="button" class="chip" data-action="set-amount" data-v="${x * 1000000}">${x} triệu</button>`).join("")}</div>
      <p class="small muted">Hệ thống cấp mã VietQR định danh riêng. Tiền nằm trong tài khoản phong tỏa tại ngân hàng đối tác, được ghi có vào ví ngay khi ngân hàng báo có.</p>
      <div class="row"><button class="btn gold">Lấy mã QR</button><button type="button" class="btn ghost" data-action="close">Hủy</button></div></form>`);
  },
  "set-amount"(el) {
    el.closest("form").amount.value = el.dataset.v;
  },
  withdraw(el) {
    openModal(`<h2>Rút tiền</h2><form data-form="withdraw">
      <div class="field"><label>Số tiền (khả dụng ${vnd(el.dataset.max)})</label><input name="amount" inputmode="numeric" required /></div>
      <p class="small muted">Tiền chỉ được chuyển về tài khoản ngân hàng chính chủ đã xác thực eKYC (${esc(state.me?.bank_name || "")} ${esc(state.me?.bank_account_masked || "")}).</p>
      <div class="row"><button class="btn">Gửi yêu cầu rút</button><button type="button" class="btn ghost" data-action="close">Hủy</button></div></form>`);
  },
  close: closeModal,
  print: () => window.print(),
  logout() {
    setToken(null);
    location.hash = "#/";
    router();
  },
  "buy-primary"() {
    if (!state.me) return (location.hash = "#/account");
    const a = currentAsset;
    const max = big(a.total_tokens) - big(a.sold_tokens) - big(a.reserved_tokens);
    qtyModal({ title: `Mua suất đầu tư ${a.asset_code}`, max: max.toString(), price: a.token_price, action: "buy-primary", wallet: true });
  },
  async vote(el) {
    if (!confirm(`Xác nhận biểu quyết "${el.dataset.d === "AGREE" ? "Đồng ý" : "Phản đối"}"? Token của bạn sẽ bị khóa chuyển nhượng tới khi kết thúc biểu quyết.`)) return;
    const r = await api(`/api/proposals/${el.dataset.id}/vote`, { method: "POST", body: { decision: el.dataset.d } });
    toast(r.status === "APPROVED" ? "Đề xuất đã được thông qua!" : "Đã ghi nhận biểu quyết");
    router();
  },
  async simulate(el) {
    const r = await api("/api/dev/simulate-payment", { method: "POST", body: { transaction_id: el.dataset.id } });
    toast(`Ngân hàng: ${r.result}`);
    router();
  },
  async "cancel-order"(el) {
    await api(`/api/orders/${el.dataset.id}/cancel`, { method: "POST", body: {} });
    toast("Đã hủy đơn");
    router();
  },
  async "adm-kyc"(el) {
    await api(`/api/admin/kyc/${el.dataset.id}`, { method: "POST", body: { approve: el.dataset.ok === "1" } });
    router();
  },
  "adm-approve"(el) {
    openModal(`<h2>Duyệt niêm yết</h2><form data-form="approve"><input type="hidden" name="id" value="${esc(el.dataset.id)}" />
      <div class="field"><label>Gán vào SPV</label><select name="spv_id">${window.__spvs.map((s) => `<option value="${esc(s.id)}">${esc(s.company_name)}</option>`).join("")}</select></div>
      <p class="small muted">Xác nhận đã thẩm định giá, kiểm tra hồ sơ pháp lý và ký hợp đồng góp vốn/chuyển nhượng tài sản vào SPV.</p>
      <button class="btn">Mở gọi vốn</button></form>`);
  },
  "adm-reject"(el) {
    openModal(`<h2>Yêu cầu bổ sung hồ sơ</h2><form data-form="reject"><input type="hidden" name="id" value="${esc(el.dataset.id)}" />
      <div class="field"><label>Lý do</label><textarea name="reason" required></textarea></div><button class="btn danger">Gửi</button></form>`);
  },
  async "adm-activate"(el) {
    if (!confirm("Xác nhận tài sản đã sang tên SPV và giải ngân cho chủ tài sản?")) return;
    const r = await api(`/api/admin/assets/${el.dataset.id}/activate`, { method: "POST", body: {} });
    toast(`Đã kích hoạt. Huy động ${vnd(r.raised)}, quỹ dự phòng ${vnd(r.reserve)}`);
    router();
  },
  async "adm-fail"(el) {
    if (!confirm("Hủy gọi vốn và hoàn tiền 100% cho nhà đầu tư?")) return;
    const r = await api(`/api/admin/assets/${el.dataset.id}/fail-funding`, { method: "POST", body: {} });
    toast(`Đã lập ${r.refunds} lệnh hoàn tiền`);
    router();
  },
  "adm-rent"(el) {
    const d = new Date();
    const period = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    openModal(`<h2>Chia cổ tức kỳ</h2><form data-form="rent"><input type="hidden" name="id" value="${esc(el.dataset.id)}" />
      <div class="field"><label>Kỳ (YYYY-MM)</label><input name="period" value="${period}" pattern="\\d{4}-\\d{2}" required /></div>
      <div class="field"><label>Doanh thu kỳ đã về tài khoản định danh (VND)</label><input name="gross" type="number" min="1" required /></div>
      <div class="field"><label class="checkbox"><input type="checkbox" name="from_reserve" /> Lấy từ quỹ dự phòng thuê (khi bên thuê chậm trả)</label></div>
      <div class="row"><button class="btn ghost" value="preview">Xem trước</button><button class="btn" value="run">Chia cổ tức</button></div>
      <div id="preview"></div></form>`);
  },
  "adm-exit"(el) {
    openModal(`<h2>Tất toán / Thoái vốn</h2><form data-form="exit"><input type="hidden" name="id" value="${esc(el.dataset.id)}" />
      <div class="field"><label>Giá bán cuối cùng / tiền bồi thường (VND)</label><input name="price" type="number" min="1" required /></div>
      <div class="row"><button class="btn ghost" value="preview">Xem phân bổ</button><button class="btn danger" value="run">Thực hiện tất toán</button></div>
      <div id="preview"></div></form>`);
  },
  "adm-halt"(el) {
    openModal(`<h2>Tạm ngừng giao dịch khẩn cấp</h2><form data-form="halt"><input type="hidden" name="id" value="${esc(el.dataset.id)}" />
      <div class="field"><label>URL văn bản thông báo chính thức (thu hồi đất, tranh chấp văn bằng, nghi vấn nguồn gốc…)</label><input name="notice_url" required placeholder="https://…" /></div>
      <p class="small muted">Toàn bộ lệnh bán & đơn chờ thanh toán sẽ bị hủy, token được trả về người bán, và mọi cổ đông nhận thông báo khẩn.</p>
      <button class="btn danger">Tạm ngừng</button></form>`);
  },
  async "adm-resume"(el) {
    await api(`/api/admin/assets/${el.dataset.id}/resume`, { method: "POST", body: {} });
    router();
  },
  async "adm-buyback"(el) {
    if (!confirm("Xác nhận chủ cũ đã nộp đủ tiền chuộc lại vào tài khoản phong tỏa?")) return;
    await api(`/api/admin/proposals/${el.dataset.id}/buyback`, { method: "POST", body: {} });
    toast("Đã thực hiện chuộc lại");
    router();
  },
  async "adm-csv"(el) {
    const res = await fetch(`/api/admin/batches/${el.dataset.id}/csv`, { headers: { Authorization: `Bearer ${state.token}` } });
    if (!res.ok) throw new Error("Không tải được bảng kê");
    const url = URL.createObjectURL(await res.blob());
    const link = document.createElement("a");
    link.href = url;
    link.download = `bang-ke-chi-${el.dataset.id.slice(0, 8)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  },
  async "adm-paid"(el) {
    if (!confirm("Xác nhận đã thực hiện chi trên ứng dụng ngân hàng?")) return;
    await api(`/api/admin/batches/${el.dataset.id}/paid`, { method: "POST", body: {} });
    router();
  },
};

document.addEventListener("click", async (e) => {
  const row = e.target.closest("tr[data-href]");
  if (row && !e.target.closest("[data-action]")) {
    location.hash = row.dataset.href;
    return;
  }
  const el = e.target.closest("[data-action]");
  if (!el || !actions[el.dataset.action]) return;
  e.preventDefault();
  try {
    await actions[el.dataset.action](el);
  } catch (err) {
    toast(err.message, true);
  }
});

document.addEventListener("submit", async (e) => {
  const f = e.target.closest("form[data-form]");
  if (!f) return;
  e.preventDefault();
  const btns = f.querySelectorAll("button");
  for (const b of btns) b.disabled = true;
  try {
    await forms[f.dataset.form](f, e.submitter);
  } catch (err) {
    toast(err.code === "KYC_REQUIRED" ? "Bạn cần hoàn tất eKYC (mục Tài khoản) trước." : err.message, true);
  } finally {
    for (const b of btns) b.disabled = false;
  }
});

window.addEventListener("hashchange", router);

(async () => {
  const ref = new URLSearchParams(location.hash.split("?")[1] || "").get("ref");
  if (ref) localStorage.setItem("tvn_ref", ref);
  state.meta = await api("/api/meta");
  await refreshMe();
  startStream();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  router();
})();
