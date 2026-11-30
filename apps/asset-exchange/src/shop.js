// Chợ hàng hóa & dịch vụ thông dụng.
// - Chỉ hộ kinh doanh / doanh nghiệp đã được sàn xác minh mới được bán; sàn nhận làm hộ thủ tục đăng ký hộ kinh doanh.
// - Ngành có điều kiện (dược, khám chữa bệnh, bảo hiểm, thực phẩm) phải khai giấy phép/chứng nhận và được sàn duyệt.
// - Tiền hàng trừ từ ví và sàn TẠM GIỮ; chỉ chuyển cho người bán khi người mua xác nhận đã nhận (hoặc quá hạn khiếu nại).
// - Địa chỉ/điện thoại giao hàng chỉ người bán của đơn đã thanh toán và sàn được xem.
import { randomUUID } from "node:crypto";
import { HttpError } from "./auth.js";
import { distanceKm, geoLabel, parseGeo, sameText } from "./geo.js";
import { detectContactInfo } from "./social.js";

const BPS = 10000n;

export const SHOP_CATEGORIES = {
  FASHION: {
    label: "Thời trang",
    icon: "👗",
    subs: {
      QUAN_AO: { label: "Quần áo" },
      GIAY_DEP: { label: "Giày dép" },
      MU_NON: { label: "Mũ nón" },
      TUI_XACH: { label: "Túi xách" },
      PHU_KIEN: { label: "Phụ kiện" },
    },
  },
  HEALTH: {
    label: "Y tế · Dược · TPCN",
    icon: "🏥",
    subs: {
      THUOC_TAY: { label: "Thuốc tây (không kê đơn)", license: "GPP", cert: "Số đăng ký lưu hành", approval: true },
      DONG_Y: { label: "Đông y · dược liệu", license: "GPP", cert: "Số đăng ký / giấy phép lưu hành", approval: true },
      TPCN: { label: "Thực phẩm chức năng", cert: "Số tiếp nhận bản công bố sản phẩm", approval: true },
      THIET_BI_YT: { label: "Thiết bị y tế", cert: "Số công bố / số lưu hành", approval: true },
      KHAM_BENH: { label: "Đặt khám bác sĩ (tây y, đông y)", kind: "SERVICE", license: "KCB", approval: true, booking: true },
      DIEU_DUONG: { label: "Điều dưỡng tại nhà", kind: "SERVICE", license: "KCB", approval: true, booking: true, home: true },
      HO_SINH: { label: "Hộ sinh tại nhà", kind: "SERVICE", license: "KCB", approval: true, booking: true, home: true },
    },
  },
  INSURANCE: {
    label: "Bảo hiểm",
    icon: "🛡️",
    subs: Object.fromEntries(
      [
        ["NHAN_THO", "Nhân thọ"],
        ["SUC_KHOE", "Sức khỏe"],
        ["XE", "Xe cơ giới"],
        ["NHA", "Nhà ở · tài sản"],
        ["DU_LICH", "Du lịch"],
        ["BH_KHAC", "Bảo hiểm khác"],
      ].map(([k, label]) => [k, { label, kind: "LEAD", license: "INSURANCE", approval: true }]),
    ),
  },
  FOOD: {
    label: "Thực phẩm",
    icon: "🍱",
    subs: {
      DAC_SAN: { label: "Đặc sản địa phương", cert: "Giấy chứng nhận ATTP / bản tự công bố" },
      TUOI_SONG: { label: "Thực phẩm tươi sống", cert: "Giấy chứng nhận ATTP / bản tự công bố" },
      CHE_BIEN: { label: "Thực phẩm chế biến, đóng gói", cert: "Giấy chứng nhận ATTP / bản tự công bố" },
      DO_UONG: { label: "Đồ uống", cert: "Giấy chứng nhận ATTP / bản tự công bố" },
    },
  },
  EDUCATION: {
    label: "Giáo dục",
    icon: "🎓",
    subs: Object.fromEntries(
      [
        ["ON_THI", "Ôn thi các cấp"],
        ["HSG", "Bồi dưỡng học sinh giỏi"],
        ["TIN_HOC", "Tin học"],
        ["CONG_NGHE", "Công nghệ · lập trình"],
        ["NGOAI_NGU", "Ngoại ngữ"],
      ].map(([k, label]) => [k, { label, kind: "SERVICE" }]),
    ),
  },
};

export const LICENSE_KINDS = {
  GPP: "Giấy chứng nhận đủ điều kiện kinh doanh dược (GPP)",
  KCB: "Giấy phép hoạt động khám chữa bệnh / chứng chỉ hành nghề",
  ATTP: "Giấy chứng nhận cơ sở đủ điều kiện ATTP",
  INSURANCE: "Giấy phép kinh doanh / đại lý bảo hiểm",
  EDU: "Giấy phép hoạt động giáo dục (nếu có)",
};

export const CARRIERS = {
  DOMESTIC: { GHN: "Giao Hàng Nhanh", GHTK: "Giao Hàng Tiết Kiệm", VIETTEL_POST: "Viettel Post", VNPOST: "VNPost / EMS", JT: "J&T Express", NINJAVAN: "Ninja Van", AHAMOVE: "Ahamove (nội thành)", SELF: "Người bán tự giao" },
  INTERNATIONAL: { DHL: "DHL Express", FEDEX: "FedEx", UPS: "UPS", EMS_INTL: "EMS quốc tế (VNPost)" },
};

export const SHOP_SCHEMA = `
CREATE TABLE IF NOT EXISTS merchants (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('HOUSEHOLD','COMPANY')),
  business_name TEXT NOT NULL,
  registration_no TEXT NOT NULL,
  tax_code TEXT NOT NULL,
  vat_invoice INTEGER NOT NULL DEFAULT 0,
  einvoice_provider TEXT NOT NULL DEFAULT '',
  licenses_json TEXT NOT NULL DEFAULT '[]',
  province TEXT, district TEXT, ward TEXT, lat_e2 INTEGER, lng_e2 INTEGER,
  ship_fee_domestic INTEGER NOT NULL DEFAULT 0 CHECK (ship_fee_domestic >= 0),
  ship_fee_international INTEGER NOT NULL DEFAULT 0 CHECK (ship_fee_international >= 0),
  ships_international INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','VERIFIED','REJECTED')),
  review_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS shop_products (
  id TEXT PRIMARY KEY,
  merchant_id TEXT NOT NULL REFERENCES merchants(id),
  category TEXT NOT NULL,
  subcategory TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('GOODS','SERVICE','LEAD')),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price INTEGER NOT NULL CHECK (price >= 0),
  unit TEXT NOT NULL DEFAULT 'cái',
  stock INTEGER CHECK (stock IS NULL OR stock >= 0),
  cert_no TEXT NOT NULL DEFAULT '',
  cert_issuer TEXT NOT NULL DEFAULT '',
  trace_code TEXT NOT NULL DEFAULT '',
  origin TEXT NOT NULL DEFAULT '',
  has_vat INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','ACTIVE','REJECTED','HIDDEN')),
  review_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_shop_products ON shop_products(status, category, subcategory);
CREATE TABLE IF NOT EXISTS shop_orders (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  buyer_id TEXT NOT NULL REFERENCES users(id),
  merchant_id TEXT NOT NULL REFERENCES merchants(id),
  items_json TEXT NOT NULL,
  subtotal INTEGER NOT NULL,
  shipping_fee INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL,
  platform_fee INTEGER NOT NULL DEFAULT 0,
  ship_method TEXT NOT NULL DEFAULT 'NONE' CHECK (ship_method IN ('NONE','DOMESTIC','INTERNATIONAL')),
  recipient_json TEXT NOT NULL DEFAULT '{}',
  vat_request_json TEXT,
  appointment_at TEXT,
  note TEXT NOT NULL DEFAULT '',
  carrier TEXT, tracking_no TEXT,
  invoice_no TEXT, invoice_lookup TEXT,
  status TEXT NOT NULL CHECK (status IN ('PAID','SHIPPED','COMPLETED','CANCELLED','DISPUTED','REFUNDED')),
  dispute_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  shipped_at TEXT,
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_shop_orders_buyer ON shop_orders(buyer_id, created_at);
CREATE INDEX IF NOT EXISTS idx_shop_orders_merchant ON shop_orders(merchant_id, created_at);
CREATE TABLE IF NOT EXISTS service_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('HKD_REGISTRATION')),
  data_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','DONE')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

const text = (v, name, { max = 200, required = true } = {}) => {
  const s = String(v ?? "").trim();
  if (!s && required) throw new HttpError(400, `Thiếu ${name}`);
  if (s.length > max) throw new HttpError(400, `${name} quá dài (tối đa ${max} ký tự)`);
  return s;
};
const money = (v, name) => {
  const s = String(v ?? "0").trim();
  if (!/^\d{1,13}$/.test(s)) throw new HttpError(400, `${name} phải là số nguyên không âm`);
  return BigInt(s);
};

export function createShop({ db, config, social, ex, loyalty }) {
  db.exec(SHOP_SCHEMA);
  const oc = new Set(db.raw.prepare("PRAGMA table_info(shop_orders)").all().map((c) => c.name));
  if (!oc.has("points_used")) db.exec("ALTER TABLE shop_orders ADD COLUMN points_used INTEGER NOT NULL DEFAULT 0");
  if (!oc.has("points_discount")) db.exec("ALTER TABLE shop_orders ADD COLUMN points_discount INTEGER NOT NULL DEFAULT 0");
  const feeBps = BigInt(config.shopFeeBps ?? 300);

  // Thông tin công khai không được chứa liên hệ / địa chỉ cụ thể
  const guardPublic = (userId, fields) => {
    const found = [...new Set(fields.flatMap((f) => detectContactInfo(f)))];
    if (found.length) {
      db.audit(userId, "CONTACT_INFO_BLOCKED", "shop", null, { types: found });
      throw new HttpError(422, `Thông tin công khai không được chứa ${found.join(", ")}. Khách liên hệ và mua qua sàn.`, "CONTACT_INFO_BLOCKED");
    }
  };

  const merchantOf = (userId) => db.get("SELECT * FROM merchants WHERE user_id = ?", userId);
  const isVerifiedMerchant = (user) => merchantOf(user.id)?.status === "VERIFIED";
  const licensesOf = (m) => JSON.parse(m.licenses_json);
  const merchantPublic = (m) => ({
    id: m.id,
    kind: m.kind,
    kind_label: m.kind === "HOUSEHOLD" ? "Hộ kinh doanh" : "Doanh nghiệp",
    business_name: m.business_name,
    registration_no: m.registration_no,
    tax_code: m.tax_code,
    vat_invoice: !!Number(m.vat_invoice),
    verified: m.status === "VERIFIED",
    licenses: licensesOf(m).map((l) => ({ kind: l.kind, label: LICENSE_KINDS[l.kind] ?? l.kind, number: l.number, issuer: l.issuer })),
    geo_label: geoLabel(m),
    ships_international: !!Number(m.ships_international),
    ship_fee_domestic: m.ship_fee_domestic,
    ship_fee_international: m.ship_fee_international,
  });

  // ----- Người bán -----
  function registerMerchant(user, input) {
    if (user.kyc_status !== "VERIFIED") throw new HttpError(403, "Bạn cần hoàn tất eKYC trước khi đăng ký bán hàng", "KYC_REQUIRED");
    const kind = input.kind === "COMPANY" ? "COMPANY" : "HOUSEHOLD";
    const businessName = text(input.business_name, "tên hộ kinh doanh / doanh nghiệp", { max: 150 });
    const registrationNo = text(input.registration_no, kind === "HOUSEHOLD" ? "số Giấy chứng nhận đăng ký hộ kinh doanh" : "mã số doanh nghiệp", { max: 50 });
    const taxCode = text(input.tax_code, "mã số thuế", { max: 14 });
    if (!/^\d{10}(-\d{3})?$|^\d{12}$/.test(taxCode)) throw new HttpError(400, "Mã số thuế gồm 10 số (hoặc 10 số-3 số), hộ kinh doanh có thể dùng 12 số CCCD");
    const geo = parseGeo(input);
    if (!geo.province || !geo.ward) throw new HttpError(400, "Cần ghi Tỉnh/thành phố và Xã/phường nơi kinh doanh");
    const licenses = (Array.isArray(input.licenses) ? input.licenses : [])
      .filter((l) => l && LICENSE_KINDS[l.kind] && String(l.number || "").trim())
      .slice(0, 10)
      .map((l) => ({ kind: l.kind, number: text(l.number, "số giấy phép", { max: 60 }), issuer: text(l.issuer, "cơ quan cấp", { max: 120, required: false }) }));
    guardPublic(user.id, [businessName, geo.province, geo.district, geo.ward]);
    const vals = [
      kind,
      businessName,
      registrationNo,
      taxCode,
      input.vat_invoice === true ? 1 : 0,
      text(input.einvoice_provider, "đơn vị hóa đơn điện tử", { max: 80, required: false }),
      JSON.stringify(licenses),
      geo.province,
      geo.district || null,
      geo.ward,
      geo.lat_e2,
      geo.lng_e2,
      money(input.ship_fee_domestic, "phí giao hàng trong nước"),
      money(input.ship_fee_international, "phí giao hàng quốc tế"),
      input.ships_international === true ? 1 : 0,
    ];
    return db.tx(() => {
      const cur = merchantOf(user.id);
      if (cur) {
        db.run(
          `UPDATE merchants SET kind=?, business_name=?, registration_no=?, tax_code=?, vat_invoice=?, einvoice_provider=?, licenses_json=?,
             province=?, district=?, ward=?, lat_e2=?, lng_e2=?, ship_fee_domestic=?, ship_fee_international=?, ships_international=?,
             status='PENDING', review_note='' WHERE id = ?`,
          ...vals,
          cur.id,
        );
        db.audit(user.id, "MERCHANT_UPDATED", "merchants", cur.id, {});
        return { id: cur.id, status: "PENDING" };
      }
      const id = randomUUID();
      db.run(
        `INSERT INTO merchants (id, user_id, kind, business_name, registration_no, tax_code, vat_invoice, einvoice_provider, licenses_json,
           province, district, ward, lat_e2, lng_e2, ship_fee_domestic, ship_fee_international, ships_international) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        id,
        user.id,
        ...vals,
      );
      db.audit(user.id, "MERCHANT_REGISTERED", "merchants", id, { kind });
      for (const a of db.all("SELECT id FROM users WHERE role = 'ADMIN'")) db.notify(a.id, "Người bán mới chờ xác minh", `${businessName} (${kind === "HOUSEHOLD" ? "hộ kinh doanh" : "doanh nghiệp"})`, "INFO");
      return { id, status: "PENDING" };
    });
  }

  function reviewMerchant(admin, id, approve, note) {
    const m = db.get("SELECT * FROM merchants WHERE id = ?", id);
    if (!m) throw new HttpError(404, "Không tìm thấy người bán");
    db.run("UPDATE merchants SET status = ?, review_note = ? WHERE id = ?", approve ? "VERIFIED" : "REJECTED", String(note ?? "").slice(0, 300), id);
    db.audit(admin.id, approve ? "MERCHANT_VERIFIED" : "MERCHANT_REJECTED", "merchants", id, {});
    db.notify(m.user_id, approve ? "Gian hàng đã được xác minh" : "Hồ sơ người bán chưa đạt", approve ? "Bạn có thể đăng sản phẩm/dịch vụ trên Chợ." : `Lý do: ${note || "cần bổ sung giấy tờ"}`, approve ? "INFO" : "WARNING");
  }

  // Dịch vụ đăng ký hộ kinh doanh hộ người dùng
  function requestHkdRegistration(user, input) {
    const data = {
      owner_name: text(input.owner_name, "họ tên chủ hộ", { max: 120 }),
      business_name: text(input.business_name, "tên hộ kinh doanh dự kiến", { max: 150 }),
      business_line: text(input.business_line, "ngành nghề kinh doanh", { max: 300 }),
      province: text(input.province, "tỉnh/thành phố", { max: 100 }),
      ward: text(input.ward, "xã/phường", { max: 100 }),
      capital: text(input.capital, "vốn kinh doanh", { max: 40, required: false }),
      note: text(input.note, "ghi chú", { max: 500, required: false }),
    };
    const id = randomUUID();
    db.run("INSERT INTO service_requests (id, user_id, kind, data_json) VALUES (?,?,?,?)", id, user.id, "HKD_REGISTRATION", JSON.stringify(data));
    for (const a of db.all("SELECT id FROM users WHERE role = 'ADMIN'")) db.notify(a.id, "Yêu cầu đăng ký hộ kinh doanh", `${data.owner_name} – ${data.business_name}`, "INFO");
    return { id };
  }

  // ----- Sản phẩm / dịch vụ -----
  function subDef(category, sub) {
    const c = SHOP_CATEGORIES[category];
    const d = c?.subs[sub];
    if (!d) throw new HttpError(400, "Ngành hàng không hợp lệ");
    return d;
  }

  function createProduct(user, input) {
    const m = merchantOf(user.id);
    if (!m || m.status !== "VERIFIED") throw new HttpError(403, "Chỉ hộ kinh doanh / doanh nghiệp đã được sàn xác minh mới được bán hàng", "NOT_MERCHANT");
    const category = String(input.category || "");
    const sub = String(input.subcategory || "");
    const def = subDef(category, sub);
    if (def.license && !licensesOf(m).some((l) => l.kind === def.license)) {
      throw new HttpError(403, `Ngành này cần ${LICENSE_KINDS[def.license]}. Hãy bổ sung trong hồ sơ người bán để sàn xác minh lại.`, "LICENSE_REQUIRED");
    }
    const kind = def.kind ?? "GOODS";
    const title = text(input.title, "tên sản phẩm", { max: 200 });
    const description = text(input.description, "mô tả", { max: 5000, required: false });
    const certNo = text(input.cert_no, def.cert ?? "số chứng nhận", { max: 80, required: !!def.cert });
    const traceCode = text(input.trace_code, "mã truy xuất nguồn gốc", { max: 120, required: false });
    const origin = text(input.origin, "xuất xứ", { max: 120, required: false });
    if (sub === "THUOC_TAY" && input.otc_confirm !== true) throw new HttpError(400, "Chỉ được bán thuốc không kê đơn. Hãy xác nhận sản phẩm không thuộc danh mục thuốc kê đơn.");
    if (/thuoc ke don|khang sinh/.test(title.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d"))) {
      throw new HttpError(400, "Không được bán thuốc kê đơn / kháng sinh trên sàn");
    }
    guardPublic(user.id, [title, description, origin, input.unit]);
    const price = money(input.price, "giá");
    const stock = kind === "GOODS" ? money(input.stock ?? 0, "tồn kho") : null;
    const mediaIds = Array.isArray(input.media_ids) ? input.media_ids.map(String).slice(0, 8) : [];
    return db.tx(() => {
      for (const mid of mediaIds) {
        if (!db.get("SELECT 1 FROM media WHERE id = ? AND uploader_id = ? AND post_id IS NULL AND product_id IS NULL", mid, user.id)) {
          throw new HttpError(400, "Ảnh/video đính kèm không hợp lệ hoặc đã dùng");
        }
      }
      const id = randomUUID();
      const status = def.approval ? "PENDING" : "ACTIVE";
      db.run(
        `INSERT INTO shop_products (id, merchant_id, category, subcategory, kind, title, description, price, unit, stock, cert_no, cert_issuer, trace_code, origin, has_vat, status)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        id,
        m.id,
        category,
        sub,
        kind,
        title,
        description,
        price,
        text(input.unit, "đơn vị", { max: 20, required: false }) || (kind === "GOODS" ? "cái" : "lượt"),
        stock,
        certNo,
        text(input.cert_issuer, "cơ quan cấp", { max: 120, required: false }),
        traceCode,
        origin,
        input.has_vat === true && Number(m.vat_invoice) ? 1 : 0,
        status,
      );
      mediaIds.forEach((mid, i) => db.run("UPDATE media SET product_id = ?, position = ? WHERE id = ?", id, i, mid));
      db.audit(user.id, "PRODUCT_CREATED", "shop_products", id, { category, sub, status });
      return { id, status };
    });
  }

  const productView = (p, { withMerchant = true } = {}) => {
    const m = db.get("SELECT * FROM merchants WHERE id = ?", p.merchant_id);
    const def = SHOP_CATEGORIES[p.category]?.subs[p.subcategory] ?? {};
    return {
      ...p,
      category_label: SHOP_CATEGORIES[p.category]?.label,
      subcategory_label: def.label,
      booking: !!def.booking,
      home_visit: !!def.home,
      has_vat: !!Number(p.has_vat),
      has_cert: !!p.cert_no,
      has_trace: !!p.trace_code,
      seller_user_id: m.user_id,
      geo_label: geoLabel(m),
      lat: m.lat_e2 == null ? null : Number(m.lat_e2) / 100,
      lng: m.lng_e2 == null ? null : Number(m.lng_e2) / 100,
      merchant: withMerchant ? merchantPublic(m) : undefined,
      media: db.all("SELECT id, kind FROM media WHERE product_id = ? ORDER BY position", p.id),
    };
  };

  function listProducts(q) {
    const where = ["p.status = 'ACTIVE'", "m.status = 'VERIFIED'"];
    const params = [];
    if (q.get("category")) {
      where.push("p.category = ?");
      params.push(q.get("category"));
    }
    if (q.get("subcategory")) {
      where.push("p.subcategory = ?");
      params.push(q.get("subcategory"));
    }
    if (q.get("merchant_id")) {
      where.push("p.merchant_id = ?");
      params.push(q.get("merchant_id"));
    }
    if (q.get("merchant_kind") === "HOUSEHOLD" || q.get("merchant_kind") === "COMPANY") {
      where.push("m.kind = ?");
      params.push(q.get("merchant_kind"));
    }
    if (q.get("vat") === "1") where.push("p.has_vat = 1");
    if (q.get("cert") === "1") where.push("p.cert_no <> ''");
    if (q.get("trace") === "1") where.push("p.trace_code <> ''");
    const bound = (k) => (/^\d{1,13}$/.test(q.get(k) || "") ? BigInt(q.get(k)) : null);
    if (bound("price_min") !== null) {
      where.push("p.price >= ?");
      params.push(bound("price_min"));
    }
    if (bound("price_max") !== null) {
      where.push("p.price <= ?");
      params.push(bound("price_max"));
    }
    let list = db
      .all(`SELECT p.* FROM shop_products p JOIN merchants m ON m.id = p.merchant_id WHERE ${where.join(" AND ")} ORDER BY p.created_at DESC LIMIT 2000`, ...params)
      .map((p) => productView(p));
    const s = (q.get("q") || "").slice(0, 60);
    if (s) list = list.filter((p) => [p.title, p.merchant.business_name, p.origin, p.subcategory_label].some((x) => x && sameText(x, s)));
    for (const k of ["province", "ward"]) {
      const v = (q.get(k) || "").slice(0, 100);
      if (v) list = list.filter((p) => sameText(p.geo_label, v) || (k === "province" && p.origin && sameText(p.origin, v)));
    }
    const lat = Number(q.get("lat"));
    const lng = Number(q.get("lng"));
    const radius = Number(q.get("radius_km"));
    if (q.get("lat") && q.get("lng") && Number.isFinite(lat) && Number.isFinite(lng)) {
      list = list
        .map((p) => ({ ...p, distance_km: p.lat == null ? null : Math.round(distanceKm(lat, lng, p.lat, p.lng) * 10) / 10 }))
        .filter((p) => !(radius > 0) || (p.distance_km !== null && p.distance_km <= radius))
        .sort((a, b) => (a.distance_km ?? 1e9) - (b.distance_km ?? 1e9));
    }
    return list.slice(0, 200);
  }

  function getProduct(user, id) {
    const p = db.get("SELECT * FROM shop_products WHERE id = ?", id);
    const m = p && db.get("SELECT * FROM merchants WHERE id = ?", p.merchant_id);
    const visible = p && p.status === "ACTIVE" && m.status === "VERIFIED";
    if (!p || (!visible && !(user && (user.role === "ADMIN" || user.id === m.user_id)))) throw new HttpError(404, "Không tìm thấy sản phẩm");
    return productView(p);
  }

  function setProductStatus(user, id, status) {
    const p = db.get("SELECT p.*, m.user_id FROM shop_products p JOIN merchants m ON m.id = p.merchant_id WHERE p.id = ?", id);
    if (!p || (p.user_id !== user.id && user.role !== "ADMIN")) throw new HttpError(404, "Không tìm thấy sản phẩm");
    if (status === "ACTIVE" && p.status !== "HIDDEN") throw new HttpError(400, "Chỉ mở lại được sản phẩm đang ẩn");
    db.run("UPDATE shop_products SET status = ? WHERE id = ?", status, id);
    db.audit(user.id, `PRODUCT_${status}`, "shop_products", id, {});
  }

  function reviewProduct(admin, id, approve, note) {
    const p = db.get("SELECT p.*, m.user_id FROM shop_products p JOIN merchants m ON m.id = p.merchant_id WHERE p.id = ?", id);
    if (!p) throw new HttpError(404, "Không tìm thấy sản phẩm");
    db.run("UPDATE shop_products SET status = ?, review_note = ? WHERE id = ?", approve ? "ACTIVE" : "REJECTED", String(note ?? "").slice(0, 300), id);
    db.audit(admin.id, approve ? "PRODUCT_APPROVED" : "PRODUCT_REJECTED", "shop_products", id, {});
    db.notify(p.user_id, approve ? "Sản phẩm đã được duyệt" : "Sản phẩm chưa được duyệt", `${p.title}${approve ? "" : ` – ${note || "cần bổ sung chứng nhận"}`}`, approve ? "INFO" : "WARNING");
  }

  // Bảo hiểm: không bán trực tiếp, tạo yêu cầu tư vấn qua tin nhắn trong sàn
  function requestConsult(user, productId) {
    const p = getProduct(user, productId);
    if (p.seller_user_id === user.id) throw new HttpError(400, "Đây là sản phẩm của bạn");
    const conv = social.openDirect(user, p.seller_user_id, null);
    social.sendMessage(user, conv.id, `Tôi muốn được tư vấn: ${p.title} (${p.subcategory_label}).`);
    return conv;
  }

  // ----- Đặt hàng & thanh toán (tạm giữ tiền) -----
  function checkout(user, input) {
    const items = Array.isArray(input.items) ? input.items.slice(0, 50) : [];
    if (!items.length) throw new HttpError(400, "Giỏ hàng trống");
    const method = input.ship_method === "INTERNATIONAL" ? "INTERNATIONAL" : "DOMESTIC";
    const r = input.recipient ?? {};
    const vat = input.vat_request ?? null;
    return db.tx(() => {
      const groups = new Map();
      for (const it of items) {
        const p = db.get("SELECT * FROM shop_products WHERE id = ?", String(it.product_id || ""));
        const qty = BigInt(/^\d{1,6}$/.test(String(it.qty ?? "")) ? it.qty : 0);
        if (!p || p.status !== "ACTIVE") throw new HttpError(409, "Có sản phẩm đã ngừng bán, vui lòng tải lại giỏ hàng");
        if (qty < 1n) throw new HttpError(400, "Số lượng không hợp lệ");
        if (p.kind === "LEAD") throw new HttpError(400, `${p.title}: sản phẩm bảo hiểm chỉ đăng ký tư vấn, không mua trực tiếp`);
        const m = db.get("SELECT * FROM merchants WHERE id = ?", p.merchant_id);
        if (m.status !== "VERIFIED") throw new HttpError(409, "Người bán đang tạm ngừng");
        if (m.user_id === user.id) throw new HttpError(400, "Không mua sản phẩm của chính mình");
        if (p.kind === "GOODS" && p.stock < qty) throw new HttpError(409, `${p.title}: chỉ còn ${p.stock} ${p.unit}`);
        if (!groups.has(m.id)) groups.set(m.id, { m, lines: [] });
        groups.get(m.id).lines.push({ p, qty });
      }
      const needAddress = [...groups.values()].some((g) => g.lines.some((l) => l.p.kind === "GOODS" || SHOP_CATEGORIES[l.p.category].subs[l.p.subcategory].home));
      const needBooking = [...groups.values()].some((g) => g.lines.some((l) => SHOP_CATEGORIES[l.p.category].subs[l.p.subcategory].booking));
      let recipient = {};
      if (needAddress) {
        recipient = {
          name: text(r.name, "tên người nhận", { max: 120 }),
          phone: text(r.phone, "số điện thoại người nhận", { max: 20 }),
          address: text(r.address, "địa chỉ nhận hàng", { max: 300 }),
          country: method === "INTERNATIONAL" ? text(r.country, "quốc gia", { max: 60 }) : "Việt Nam",
        };
        if (!/^[+\d][\d\s.-]{7,18}$/.test(recipient.phone)) throw new HttpError(400, "Số điện thoại người nhận không hợp lệ");
      }
      let appointment = null;
      if (needBooking) {
        const t = new Date(String(input.appointment_at || ""));
        if (Number.isNaN(t.getTime()) || t.getTime() < Date.now() + 30 * 60 * 1000) throw new HttpError(400, "Chọn thời gian hẹn ít nhất 30 phút sau hiện tại");
        appointment = t.toISOString();
      }
      const vatReq =
        vat && vat.tax_code
          ? {
              company: text(vat.company, "tên đơn vị mua hàng", { max: 200 }),
              tax_code: text(vat.tax_code, "mã số thuế người mua", { max: 14 }),
              address: text(vat.address, "địa chỉ trên hóa đơn", { max: 300 }),
              email: text(vat.email, "email nhận hóa đơn", { max: 120 }),
            }
          : null;
      const orders = [];
      let grand = 0n;
      for (const { m, lines } of groups.values()) {
        const hasGoods = lines.some((l) => l.p.kind === "GOODS");
        if (method === "INTERNATIONAL" && hasGoods && !Number(m.ships_international)) throw new HttpError(400, `${m.business_name} chưa nhận giao hàng quốc tế`);
        const subtotal = lines.reduce((s, l) => s + l.p.price * l.qty, 0n);
        const shipping = hasGoods ? (method === "INTERNATIONAL" ? m.ship_fee_international : m.ship_fee_domestic) : 0n;
        const total = subtotal + shipping;
        const fee = (subtotal * feeBps) / BPS;
        for (const l of lines) if (l.p.kind === "GOODS") db.run("UPDATE shop_products SET stock = stock - ? WHERE id = ?", l.qty, l.p.id);
        const id = randomUUID();
        const code = `DH${Date.now().toString(36).toUpperCase()}${randomUUID().slice(0, 4).toUpperCase()}`;
        db.run(
          `INSERT INTO shop_orders (id, code, buyer_id, merchant_id, items_json, subtotal, shipping_fee, total, platform_fee, ship_method, recipient_json, vat_request_json, appointment_at, note, status)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,'PAID')`,
          id,
          code,
          user.id,
          m.id,
          JSON.stringify(lines.map((l) => ({ product_id: l.p.id, title: l.p.title, kind: l.p.kind, unit: l.p.unit, price: String(l.p.price), qty: String(l.qty) }))),
          subtotal,
          shipping,
          total,
          fee,
          hasGoods ? method : "NONE",
          JSON.stringify(recipient),
          vatReq && Number(m.vat_invoice) ? JSON.stringify(vatReq) : null,
          appointment,
          text(input.note, "ghi chú", { max: 500, required: false }),
        );
        db.notify(m.user_id, "Đơn hàng mới", `Đơn ${code}: ${lines.length} sản phẩm, ${total} đ (sàn đang tạm giữ tiền).`, "INFO");
        db.audit(user.id, "SHOP_ORDER_PAID", "shop_orders", id, { total, merchant_id: m.id });
        grand += total;
        orders.push({ id, code, total });
      }
      // Đổi điểm TVP: tối đa 10% tiền hàng, sàn chịu phần giảm giá (người bán vẫn nhận đủ)
      let discount = 0n;
      let points = 0n;
      const want = /^\d{1,12}$/.test(String(input.use_points ?? "")) ? BigInt(input.use_points) : 0n;
      if (loyalty && want > 0n) {
        const subs = orders.map((o) => db.get("SELECT subtotal FROM shop_orders WHERE id = ?", o.id).subtotal);
        const sum = subs.reduce((a, b) => a + b, 0n);
        const max = loyalty.maxRedeem(user.id, sum);
        points = want < max ? want : max;
        let left = points;
        orders.forEach((o, i) => {
          const p = i === orders.length - 1 ? left : (points * subs[i]) / (sum || 1n);
          left -= p;
          const d = p * loyalty.rules.point_value_vnd;
          db.run("UPDATE shop_orders SET points_used = ?, points_discount = ? WHERE id = ?", p, d, o.id);
          o.points_discount = d;
          discount += d;
        });
        if (points > 0n) loyalty.post(user.id, -points, "REDEEM_SHOP", null, orders.map((o) => o.code).join(", "));
      }
      ex.debitCash(user.id, grand - discount); // ném lỗi nếu ví không đủ → toàn bộ giao dịch hủy
      return { orders, total: grand, points_used: points, discount, paid: grand - discount };
    });
  }

  const orderView = (o, viewer) => {
    const m = db.get("SELECT * FROM merchants WHERE id = ?", o.merchant_id);
    const isMerchant = viewer.id === m.user_id;
    const isBuyer = viewer.id === o.buyer_id;
    return {
      ...o,
      items: JSON.parse(o.items_json),
      items_json: undefined,
      recipient: isMerchant || isBuyer || viewer.role === "ADMIN" ? JSON.parse(o.recipient_json) : undefined,
      recipient_json: undefined,
      vat_request: o.vat_request_json ? JSON.parse(o.vat_request_json) : null,
      vat_request_json: undefined,
      merchant_name: m.business_name,
      seller_user_id: m.user_id,
      buyer_name: db.get("SELECT full_name FROM users WHERE id = ?", o.buyer_id)?.full_name,
      carrier_label: o.carrier ? (CARRIERS.DOMESTIC[o.carrier] ?? CARRIERS.INTERNATIONAL[o.carrier] ?? o.carrier) : null,
      role: isMerchant ? "MERCHANT" : isBuyer ? "BUYER" : "ADMIN",
    };
  };

  function listOrders(user, as) {
    if (as === "merchant") {
      const m = merchantOf(user.id);
      if (!m) return [];
      return db.all("SELECT * FROM shop_orders WHERE merchant_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 200", m.id).map((o) => orderView(o, user));
    }
    return db.all("SELECT * FROM shop_orders WHERE buyer_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 200", user.id).map((o) => orderView(o, user));
  }

  function loadOrder(user, id, who) {
    const o = db.get("SELECT o.*, m.user_id AS seller_id FROM shop_orders o JOIN merchants m ON m.id = o.merchant_id WHERE o.id = ?", id);
    const ok = o && ((who === "merchant" && o.seller_id === user.id) || (who === "buyer" && o.buyer_id === user.id) || (who === "any" && (o.seller_id === user.id || o.buyer_id === user.id)));
    if (!ok) throw new HttpError(404, "Không tìm thấy đơn hàng");
    return o;
  }

  function release(o, actorId) {
    db.run("UPDATE shop_orders SET status = 'COMPLETED', completed_at = datetime('now') WHERE id = ?", o.id);
    ex.creditCash(o.seller_id, o.total - o.platform_fee);
    db.audit(actorId, "SHOP_ORDER_RELEASED", "shop_orders", o.id, { to_merchant: o.total - o.platform_fee, fee: o.platform_fee });
    db.notify(o.seller_id, "Tiền hàng đã về ví", `Đơn ${o.code}: +${o.total - o.platform_fee} đ (đã trừ phí sàn ${o.platform_fee} đ).`, "INFO");
    loyalty?.onShopOrderCompleted(o, o.seller_id);
  }
  function refund(o, actorId, status = "CANCELLED") {
    db.run("UPDATE shop_orders SET status = ?, completed_at = datetime('now') WHERE id = ?", status, o.id);
    ex.creditCash(o.buyer_id, o.total - (o.points_discount ?? 0n));
    if (o.points_used > 0n) loyalty?.post(o.buyer_id, o.points_used, "REFUND_SHOP", o.id, o.code);
    for (const it of JSON.parse(o.items_json)) if (it.kind === "GOODS") db.run("UPDATE shop_products SET stock = stock + ? WHERE id = ?", BigInt(it.qty), it.product_id);
    db.audit(actorId, status === "REFUNDED" ? "SHOP_ORDER_REFUNDED" : "SHOP_ORDER_CANCELLED", "shop_orders", o.id, { refund: o.total });
    db.notify(o.buyer_id, "Đã hoàn tiền đơn hàng", `Đơn ${o.code}: hoàn ${o.total - (o.points_discount ?? 0n)} đ về ví${o.points_used > 0n ? ` và ${o.points_used} điểm TVP` : ""}.`, "INFO");
  }

  function orderAction(user, id, action, body = {}) {
    return db.tx(() => {
      if (action === "ship") {
        const o = loadOrder(user, id, "merchant");
        if (o.status !== "PAID") throw new HttpError(409, "Đơn không ở trạng thái chờ giao");
        let carrier = null;
        let tracking = null;
        if (o.ship_method !== "NONE") {
          carrier = String(body.carrier || "");
          const list = o.ship_method === "INTERNATIONAL" ? CARRIERS.INTERNATIONAL : CARRIERS.DOMESTIC;
          if (!list[carrier]) throw new HttpError(400, "Chọn đơn vị vận chuyển");
          tracking = carrier === "SELF" ? "" : text(body.tracking_no, "mã vận đơn", { max: 60 });
        }
        db.run("UPDATE shop_orders SET status = 'SHIPPED', carrier = ?, tracking_no = ?, shipped_at = datetime('now') WHERE id = ?", carrier, tracking, o.id);
        db.notify(o.buyer_id, o.ship_method === "NONE" ? "Người bán đã xác nhận dịch vụ" : "Đơn hàng đang được giao", `Đơn ${o.code}${tracking ? ` – mã vận đơn ${tracking}` : ""}. Khi nhận đủ, hãy bấm “Đã nhận hàng”.`, "INFO");
        return { ok: true };
      }
      if (action === "invoice") {
        const o = loadOrder(user, id, "merchant");
        if (!["PAID", "SHIPPED", "COMPLETED"].includes(o.status)) throw new HttpError(409, "Đơn đã hủy");
        db.run("UPDATE shop_orders SET invoice_no = ?, invoice_lookup = ? WHERE id = ?", text(body.invoice_no, "số hóa đơn", { max: 40 }), text(body.invoice_lookup, "mã tra cứu", { max: 80, required: false }), o.id);
        db.notify(o.buyer_id, "Đã xuất hóa đơn", `Đơn ${o.code}: hóa đơn số ${body.invoice_no}.`, "INFO");
        return { ok: true };
      }
      if (action === "confirm") {
        const o = loadOrder(user, id, "buyer");
        if (o.status !== "SHIPPED") throw new HttpError(409, "Chỉ xác nhận khi đơn đang giao / dịch vụ đã được xác nhận");
        release(o, user.id);
        return { ok: true };
      }
      if (action === "cancel") {
        const o = loadOrder(user, id, "any");
        if (o.status !== "PAID") throw new HttpError(409, "Chỉ hủy được đơn chưa giao");
        refund(o, user.id);
        if (o.buyer_id === user.id) db.notify(o.seller_id, "Khách đã hủy đơn", `Đơn ${o.code}`, "WARNING");
        return { ok: true };
      }
      if (action === "dispute") {
        const o = loadOrder(user, id, "buyer");
        if (o.status !== "SHIPPED") throw new HttpError(409, "Chỉ khiếu nại đơn đang giao");
        db.run("UPDATE shop_orders SET status = 'DISPUTED', dispute_reason = ? WHERE id = ?", text(body.reason, "lý do khiếu nại", { max: 500 }), o.id);
        db.notify(o.seller_id, "Khách khiếu nại đơn hàng", `Đơn ${o.code}. Sàn đang giữ tiền tới khi xử lý xong.`, "WARNING");
        for (const a of db.all("SELECT id FROM users WHERE role = 'ADMIN'")) db.notify(a.id, "Khiếu nại đơn hàng", `Đơn ${o.code}`, "WARNING");
        return { ok: true };
      }
      throw new HttpError(404, "Thao tác không hợp lệ");
    });
  }

  function resolveDispute(admin, id, refundBuyer) {
    return db.tx(() => {
      const o = db.get("SELECT o.*, m.user_id AS seller_id FROM shop_orders o JOIN merchants m ON m.id = o.merchant_id WHERE o.id = ?", id);
      if (!o || o.status !== "DISPUTED") throw new HttpError(404, "Không có khiếu nại cần xử lý");
      if (refundBuyer) refund(o, admin.id, "REFUNDED");
      else release(o, admin.id);
    });
  }

  // Quá 10 ngày kể từ khi giao mà khách không xác nhận/khiếu nại → tự chuyển tiền cho người bán
  function autoComplete() {
    const due = db.all(
      "SELECT o.*, m.user_id AS seller_id FROM shop_orders o JOIN merchants m ON m.id = o.merchant_id WHERE o.status = 'SHIPPED' AND o.shipped_at < datetime('now', '-10 days')",
    );
    for (const o of due) db.tx(() => release(o, null));
    return due.length;
  }

  // Người mua đã hoàn tất thanh toán đơn hàng của người bán → được trao đổi liên hệ trong tin nhắn riêng
  const boughtFromMerchant = (buyerId, sellerUserId) =>
    !!db.get(
      "SELECT 1 FROM shop_orders o JOIN merchants m ON m.id = o.merchant_id WHERE o.buyer_id = ? AND m.user_id = ? AND o.status IN ('PAID','SHIPPED','COMPLETED','DISPUTED') LIMIT 1",
      buyerId,
      sellerUserId,
    );

  function myMerchant(user) {
    const m = merchantOf(user.id);
    return {
      merchant: m ? { ...merchantPublic(m), status: m.status, review_note: m.review_note, einvoice_provider: m.einvoice_provider } : null,
      products: m ? db.all("SELECT * FROM shop_products WHERE merchant_id = ? ORDER BY created_at DESC", m.id).map((p) => productView(p, { withMerchant: false })) : [],
      hkd_requests: db.all("SELECT id, data_json, status, created_at FROM service_requests WHERE user_id = ? ORDER BY created_at DESC", user.id).map((r) => ({ ...r, data: JSON.parse(r.data_json), data_json: undefined })),
    };
  }

  // Bảng điều khiển chế độ Bán
  function sellerDashboard(user) {
    const m = merchantOf(user.id);
    if (!m) return { merchant: null };
    const sum = (where, ...p) => db.get(`SELECT COALESCE(SUM(total - platform_fee),0) AS s, COUNT(*) AS n FROM shop_orders WHERE merchant_id = ? AND ${where}`, m.id, ...p);
    const count = (st) => db.get("SELECT COUNT(*) AS n FROM shop_orders WHERE merchant_id = ? AND status = ?", m.id, st).n;
    const month = new Date().toISOString().slice(0, 7);
    return {
      merchant: { id: m.id, business_name: m.business_name, status: m.status, review_note: m.review_note },
      orders: { to_ship: count("PAID"), shipping: count("SHIPPED"), disputed: count("DISPUTED"), completed: count("COMPLETED") },
      revenue_total: sum("status = 'COMPLETED'").s,
      revenue_month: sum("status = 'COMPLETED' AND substr(completed_at,1,7) = ?", month).s,
      escrow_pending: sum("status IN ('PAID','SHIPPED','DISPUTED')").s,
      recent_orders: db.all("SELECT id, code, status, total, created_at FROM shop_orders WHERE merchant_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 5", m.id),
      low_stock: db.all("SELECT id, title, stock, unit FROM shop_products WHERE merchant_id = ? AND kind = 'GOODS' AND status = 'ACTIVE' AND stock <= 5 ORDER BY stock LIMIT 20", m.id),
      products: {
        active: db.get("SELECT COUNT(*) AS n FROM shop_products WHERE merchant_id = ? AND status = 'ACTIVE'", m.id).n,
        pending: db.get("SELECT COUNT(*) AS n FROM shop_products WHERE merchant_id = ? AND status = 'PENDING'", m.id).n,
        rejected: db.all("SELECT id, title, review_note FROM shop_products WHERE merchant_id = ? AND status = 'REJECTED' LIMIT 10", m.id),
      },
    };
  }

  function adminOverview() {
    return {
      merchants: db.all("SELECT m.*, u.full_name, u.email FROM merchants m JOIN users u ON u.id = m.user_id ORDER BY m.status = 'PENDING' DESC, m.created_at DESC LIMIT 200").map((m) => ({ ...merchantPublic(m), status: m.status, owner: m.full_name, email: m.email, created_at: m.created_at })),
      pending_products: db.all("SELECT * FROM shop_products WHERE status = 'PENDING' ORDER BY created_at").map((p) => productView(p)),
      disputes: db.all("SELECT * FROM shop_orders WHERE status = 'DISPUTED' ORDER BY created_at").map((o) => orderView(o, { id: "", role: "ADMIN" })),
      hkd_requests: db.all("SELECT r.*, u.full_name, u.email FROM service_requests r JOIN users u ON u.id = r.user_id ORDER BY r.status = 'OPEN' DESC, r.created_at DESC LIMIT 200").map((r) => ({ ...r, data: JSON.parse(r.data_json), data_json: undefined })),
      stats: {
        gmv: db.get("SELECT COALESCE(SUM(total),0) AS s FROM shop_orders WHERE status IN ('PAID','SHIPPED','COMPLETED','DISPUTED')").s,
        escrow: db.get("SELECT COALESCE(SUM(total),0) AS s FROM shop_orders WHERE status IN ('PAID','SHIPPED','DISPUTED')").s,
        fee_revenue: db.get("SELECT COALESCE(SUM(platform_fee),0) AS s FROM shop_orders WHERE status = 'COMPLETED'").s,
      },
    };
  }

  function markHkdDone(admin, id) {
    const r = db.get("SELECT * FROM service_requests WHERE id = ?", id);
    if (!r) throw new HttpError(404, "Không tìm thấy yêu cầu");
    db.run("UPDATE service_requests SET status = 'DONE' WHERE id = ?", id);
    db.notify(r.user_id, "Đăng ký hộ kinh doanh", "Sàn đã hoàn tất hỗ trợ thủ tục. Bạn có thể đăng ký bán hàng với số Giấy chứng nhận đăng ký hộ kinh doanh.", "INFO");
    db.audit(admin.id, "HKD_REQUEST_DONE", "service_requests", id, {});
  }

  return {
    isVerifiedMerchant,
    registerMerchant,
    reviewMerchant,
    requestHkdRegistration,
    markHkdDone,
    createProduct,
    listProducts,
    getProduct,
    setProductStatus,
    reviewProduct,
    requestConsult,
    checkout,
    listOrders,
    orderAction,
    resolveDispute,
    autoComplete,
    boughtFromMerchant,
    myMerchant,
    sellerDashboard,
    adminOverview,
  };
}
