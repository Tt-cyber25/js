// Dữ liệu mẫu cho môi trường demo. KHÔNG chạy trong production.
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { hashPassword } from "./auth.js";

export const DEMO_PASSWORD = "Demo@12345";

export function seed(ledger, db, shop) {
  const mkUser = (full_name, email, role, cccd, bank) => {
    let u;
    if (role === "ADMIN") {
      const id = randomUUID();
      db.run(
        "INSERT INTO users (id, full_name, email, password_hash, role) VALUES (?,?,?,?,'ADMIN')",
        id,
        full_name,
        email,
        hashPassword(DEMO_PASSWORD),
      );
      u = { id };
    } else {
      u = ledger.registerUser({ full_name, email, password: DEMO_PASSWORD, role });
    }
    ledger.submitKyc(u.id, { cccd_number: cccd, bank_account_number: bank, bank_name: "Vietcombank" });
    return u.id;
  };

  const admin = mkUser("Quản trị viên", "admin@demo.vn", "ADMIN", "001090000001", "0011000000001");
  const ownerA = mkUser("Nguyễn Văn An", "owner@demo.vn", "OWNER", "025080000002", "0011000000002");
  const ownerB = mkUser("Trần Thị Bích", "owner2@demo.vn", "OWNER", "001085000003", "0011000000003");
  const inv1 = mkUser("Lê Minh Châu", "investor@demo.vn", "INVESTOR", "001095000004", "0011000000004");
  const inv2 = mkUser("Phạm Quốc Dũng", "investor2@demo.vn", "INVESTOR", "001092000005", "0011000000005");
  const inv3 = mkUser("Hoàng Thu Hà", "investor3@demo.vn", "INVESTOR", "001098000006", "0011000000006");
  for (const id of [admin, ownerA, ownerB, inv1, inv2, inv3]) ledger.reviewKyc(admin, id, true);

  const spv1 = ledger.createSpv(admin, {
    company_name: "Công ty TNHH SPV Tài sản Số 01",
    tax_code: "0109999001",
    bank_custodian_name: "Ngân hàng Lưu ký Đối tác (demo)",
    custody_certificate_url: "/docs/custody-demo.html",
  });
  const spv2 = ledger.createSpv(admin, {
    company_name: "Công ty CP SPV Sở hữu trí tuệ 02",
    tax_code: "0109999002",
    bank_custodian_name: "Ngân hàng Lưu ký Đối tác (demo)",
    custody_certificate_url: "/docs/custody-demo.html",
  });

  const doc = (doc_type, title) => ({ doc_type, title, url: "/docs/sample-redacted.html" });
  const buy = (userId, assetId, qty) => {
    const o = ledger.createPrimaryOrder(userId, assetId, qty);
    ledger.handleBankPayment({ reference_code: o.reference_code, amount: o.amount, bank_txn_id: `SEED-${o.reference_code}` });
  };

  // 1) Bất động sản – đang gọi vốn, Bán & thuê lại 50%
  const re = ledger.submitAsset(ownerA, {
    asset_type: "REAL_ESTATE",
    title: "Lô đất thổ cư mặt đường tỉnh lộ – Việt Trì",
    description: "Đất sạch 0% nợ, chủ đất góp vốn bằng quyền sử dụng đất vào SPV và thuê lại 50% làm mặt bằng kinh doanh.",
    province: "Phú Thọ", ward: "Phường Việt Trì", lat: 21.32, lng: 105.4,
    valuation_amount: 2_000_000_000,
    soft_cap_bps: 3000,
    is_sale_leaseback: true,
    monthly_rent_commitment: 14_000_000,
    tags: ["Đất sạch 0% nợ", "Bán & Thuê lại 50%"],
    metadata: { address: "Tỉnh lộ 2, Việt Trì, Phú Thọ", area_m2: "180", land_use_term: "Lâu dài", encumbrance: "Không" },
    documents: [doc("LAND_CERT", "Bản sao Sổ đỏ (đã che)"), doc("CUSTODY", "Chứng thư lưu ký ngân hàng"), doc("PLANNING", "Trích lục bản đồ quy hoạch")],
  });
  ledger.approveAsset(admin, re.id, { spv_id: spv1 });
  buy(inv1, re.id, 20_000);
  buy(inv2, re.id, 15_000);

  // 2) Bằng sáng chế – đang vận hành, có cổ tức & đề xuất nâng giá trị
  const pt = ledger.submitAsset(ownerB, {
    asset_type: "PATENT",
    title: "Sáng chế quy trình sấy lạnh nông sản tiết kiệm năng lượng",
    description: "Văn bằng độc quyền sáng chế đã chuyển nhượng cho SPV; đang li-xăng cho 3 nhà máy chế biến.",
    province: "Hà Nội", ward: "Phường Cầu Giấy", lat: 21.03, lng: 105.79,
    valuation_amount: 1_500_000_000,
    soft_cap_bps: 2000,
    monthly_rent_commitment: 12_000_000,
    tags: ["Văn bằng còn hiệu lực 14 năm", "3 hợp đồng li-xăng"],
    metadata: { patent_number: "1-00xxxxx", issuing_authority: "Cục Sở hữu trí tuệ", filing_date: "2020-03-15", expiry_date: "2040-03-15", ipc_class: "F26B" },
    documents: [doc("PATENT", "Văn bằng bảo hộ sáng chế"), doc("ASSIGNMENT", "Hợp đồng chuyển nhượng cho SPV"), doc("APPRAISAL", "Chứng thư thẩm định giá")],
  });
  ledger.approveAsset(admin, pt.id, { spv_id: spv2 });
  buy(inv1, pt.id, 30_000);
  buy(inv2, pt.id, 25_000);
  buy(inv3, pt.id, 20_000);
  ledger.activateAsset(admin, pt.id);
  ledger.distributeMonthlyRent(admin, pt.id, 12_000_000, { period: "2026-09" });
  ledger.distributeMonthlyRent(admin, pt.id, 12_500_000, { period: "2026-10" });
  ledger.createProposal(inv1, pt.id, {
    proposal_type: "VALUE_ADD_5_10_PERCENT",
    title: "Mở rộng li-xăng sang thị trường Campuchia",
    description: "Tôi đàm phán thêm 2 hợp đồng li-xăng; đề nghị hưởng 8% phần doanh thu tăng thêm so với mức cơ sở.",
    reward_bps: 800,
    voting_days: 14,
  });

  // 3) Công nghệ – đang gọi vốn
  const tc = ledger.submitAsset(ownerA, {
    asset_type: "TECHNOLOGY",
    title: "Công nghệ xử lý nước thải sinh hoạt bằng màng sinh học MBBR",
    description: "Bộ quy trình & thiết kế đã đăng ký chuyển giao, thu phí chuyển giao theo từng công trình.",
    province: "TP. Hồ Chí Minh", ward: "Phường Sài Gòn", lat: 10.78, lng: 106.7,
    valuation_amount: 800_000_000,
    soft_cap_bps: 5000,
    monthly_rent_commitment: 6_000_000,
    tags: ["TRL 8", "Đã chuyển giao 5 dự án"],
    metadata: { tech_field: "Môi trường", trl: "8", transfer_certificate: "GCN-CGCN-xx/2025", licensees: "5 doanh nghiệp xây dựng" },
    documents: [doc("TECH_TRANSFER", "GCN đăng ký chuyển giao công nghệ"), doc("APPRAISAL", "Chứng thư thẩm định giá")],
  });
  ledger.approveAsset(admin, tc.id, { spv_id: spv2 });
  buy(inv3, tc.id, 10_000);

  // 4) Sản phẩm SHTT (nhãn hiệu) – đang vận hành
  const ip = ledger.submitAsset(ownerB, {
    asset_type: "IP_PRODUCT",
    title: "Nhãn hiệu & kiểu dáng gốm men lam “Lam Thủy”",
    description: "Nhãn hiệu đã đăng ký cùng kiểu dáng công nghiệp bộ sản phẩm; thu phí nhượng quyền từ 4 xưởng gốm.",
    province: "Hà Nội", ward: "Xã Bát Tràng", lat: 20.98, lng: 105.91,
    valuation_amount: 600_000_000,
    soft_cap_bps: 2000,
    monthly_rent_commitment: 4_500_000,
    tags: ["Nhãn hiệu + Kiểu dáng CN", "Nhượng quyền 4 xưởng"],
    metadata: { ip_kind: "Nhãn hiệu, Kiểu dáng công nghiệp", registration_number: "4-0xxxxx", territory: "Việt Nam", expiry_date: "2034-06-01" },
    documents: [doc("IP_CERT", "Văn bằng bảo hộ nhãn hiệu"), doc("APPRAISAL", "Chứng thư thẩm định giá")],
  });
  ledger.approveAsset(admin, ip.id, { spv_id: spv2 });
  buy(inv1, ip.id, 8_000);
  buy(inv3, ip.id, 6_000);
  ledger.activateAsset(admin, ip.id);
  ledger.distributeMonthlyRent(admin, ip.id, 4_500_000, { period: "2026-10" });

  // 5) Tác phẩm sáng tạo – chờ thẩm định
  ledger.submitAsset(ownerA, {
    asset_type: "CREATIVE_WORK",
    title: "Bộ tranh sơn mài “Mùa nước nổi” (12 bức) và quyền khai thác bản quyền",
    description: "Quyền tài sản đối với bộ tác phẩm: in ấn, triển lãm, cấp phép hình ảnh.",
    province: "Hà Nội", ward: "Phường Hoàn Kiếm", lat: 21.03, lng: 105.85,
    valuation_amount: 900_000_000,
    monthly_rent_commitment: 5_000_000,
    tags: ["Đã đăng ký quyền tác giả"],
    metadata: { work_kind: "Mỹ thuật – sơn mài", author: "Họa sĩ (ẩn danh demo)", copyright_certificate: "GCN-QTG-xxxx/2024", license_channels: "Triển lãm, in ấn, NFT trưng bày" },
    documents: [doc("COPYRIGHT", "GCN đăng ký quyền tác giả")],
  });

  // 6) Đồ cổ – đang vận hành
  const at = ledger.submitAsset(ownerB, {
    asset_type: "ANTIQUE",
    title: "Bình gốm men rạn thời Nguyễn (thế kỷ XIX)",
    description: "Cổ vật đã đăng ký, có chứng thư giám định; lưu ký tại két ngân hàng, cho bảo tàng tư nhân thuê trưng bày.",
    province: "Huế", ward: "Phường Thuận Hóa", lat: 16.46, lng: 107.59,
    valuation_amount: 400_000_000,
    soft_cap_bps: 2500,
    monthly_rent_commitment: 2_500_000,
    tags: ["Đã đăng ký cổ vật", "Bảo hiểm toàn phần"],
    metadata: { era: "Thời Nguyễn, thế kỷ XIX", material: "Gốm men rạn", provenance: "Sưu tập gia đình, 3 đời sở hữu", appraisal_org: "Đơn vị giám định cổ vật (demo)", storage_vault: "Két lưu ký ngân hàng", insurance: "Bảo hiểm mỹ thuật 100% giá trị" },
    documents: [doc("ANTIQUE_REG", "Giấy chứng nhận đăng ký cổ vật"), doc("APPRAISAL", "Chứng thư giám định"), doc("CUSTODY", "Chứng thư lưu ký & bảo hiểm")],
  });
  ledger.approveAsset(admin, at.id, { spv_id: spv1 });
  buy(inv2, at.id, 6_000);
  buy(inv3, at.id, 4_000);
  ledger.activateAsset(admin, at.id);

  seedMarket(ledger, db, {
    users: { ownerA, ownerB, inv1, inv2, inv3 },
    assets: [
      { id: pt.id, sellers: [ownerB, inv2, inv3], buyers: [inv1, inv2, inv3, ownerA], drift: 0.004 },
      { id: ip.id, sellers: [ownerB, inv1, inv3], buyers: [inv1, inv2, inv3, ownerA], drift: 0.002 },
      { id: at.id, sellers: [ownerB, inv2, inv3], buyers: [inv1, inv2, inv3, ownerA], drift: 0.006 },
    ],
  });
  if (shop) seedShop(shop, ledger, db, { admin, ownerB, mkUser });
}

// Chợ hàng hóa & dịch vụ: người bán mẫu đã xác minh và sản phẩm mẫu
function seedShop(shop, ledger, db, { admin, ownerB, mkUser }) {
  const adminUser = { id: admin, role: "ADMIN" };
  const user = (id) => db.get("SELECT * FROM users WHERE id = ?", id);
  const merchant = (userId, input) => {
    const m = shop.registerMerchant(user(userId), input);
    shop.reviewMerchant(adminUser, m.id, true);
    return userId;
  };
  const product = (userId, input) => {
    const p = shop.createProduct(user(userId), input);
    if (p.status === "PENDING") shop.reviewProduct(adminUser, p.id, true);
  };
  const clinic = mkUser("Phòng khám Đa khoa An Tâm (demo)", "phongkham@demo.vn", "INVESTOR", "001080000007", "0011000000007");
  const insurer = mkUser("Đại lý Bảo hiểm Bình An (demo)", "baohiem@demo.vn", "INVESTOR", "001081000008", "0011000000008");
  const school = mkUser("Trung tâm Học tốt (demo)", "giaoduc@demo.vn", "INVESTOR", "001082000009", "0011000000009");
  for (const id of [clinic, insurer, school]) ledger.reviewKyc(admin, id, true);

  merchant(ownerB, {
    kind: "HOUSEHOLD", business_name: "Hộ kinh doanh Bích Phú Thọ", registration_no: "25A8-000123", tax_code: "0109999101",
    province: "Phú Thọ", ward: "Phường Việt Trì", lat: 21.32, lng: 105.4, ship_fee_domestic: 30000, ship_fee_international: 450000, ships_international: true,
  });
  product(ownerB, { category: "FOOD", subcategory: "DAC_SAN", title: "Chè Long Cốc Phú Thọ – hộp 500g", description: "Chè búp hái tay, sao thủ công.", price: 180000, stock: 120, unit: "hộp", cert_no: "ATTP-PT-2025-0456", cert_issuer: "Sở Y tế Phú Thọ (demo)", trace_code: "VN-PT-CHE-2025-0001", origin: "Phú Thọ" });
  product(ownerB, { category: "FOOD", subcategory: "DAC_SAN", title: "Bưởi Đoan Hùng – thùng 5 quả", description: "Bưởi đặc sản, hái trong tuần.", price: 250000, stock: 40, unit: "thùng", cert_no: "ATTP-PT-2025-0457", origin: "Phú Thọ" });
  product(ownerB, { category: "FASHION", subcategory: "QUAN_AO", title: "Áo dài lụa tơ tằm", description: "May đo theo số đo, giao trong 7 ngày.", price: 1200000, stock: 15, unit: "bộ" });
  product(ownerB, { category: "FASHION", subcategory: "MU_NON", title: "Nón lá bài thơ", description: "Nón lá thủ công, có in thơ.", price: 90000, stock: 60, unit: "chiếc" });

  merchant(clinic, {
    kind: "COMPANY", business_name: "Công ty TNHH Phòng khám Đa khoa An Tâm (demo)", registration_no: "0109999102", tax_code: "0109999102", vat_invoice: true, einvoice_provider: "VNPT Invoice",
    province: "Hà Nội", ward: "Phường Cầu Giấy", lat: 21.03, lng: 105.79, ship_fee_domestic: 25000,
    licenses: [{ kind: "KCB", number: "123/HNO-GPHĐ (demo)", issuer: "Sở Y tế Hà Nội" }, { kind: "GPP", number: "GPP-456/HN (demo)", issuer: "Sở Y tế Hà Nội" }],
  });
  product(clinic, { category: "HEALTH", subcategory: "KHAM_BENH", title: "Khám nội tổng quát với bác sĩ chuyên khoa", description: "Tây y. Đặt lịch, khám tại phòng khám.", price: 300000, unit: "lượt", has_vat: true });
  product(clinic, { category: "HEALTH", subcategory: "KHAM_BENH", title: "Bắt mạch, châm cứu đông y", description: "Lương y có chứng chỉ hành nghề.", price: 250000, unit: "lượt", has_vat: true });
  product(clinic, { category: "HEALTH", subcategory: "DIEU_DUONG", title: "Điều dưỡng chăm sóc tại nhà (2 giờ)", description: "Thay băng, tiêm truyền theo chỉ định, chăm sóc người cao tuổi.", price: 400000, unit: "lượt", has_vat: true });
  product(clinic, { category: "HEALTH", subcategory: "HO_SINH", title: "Hộ sinh chăm sóc mẹ và bé sau sinh tại nhà", description: "Tắm bé, chăm sóc rốn, hướng dẫn cho con bú.", price: 450000, unit: "lượt", has_vat: true });
  product(clinic, { category: "HEALTH", subcategory: "TPCN", title: "Viên uống bổ sung vitamin tổng hợp (demo)", description: "Thực phẩm này không phải là thuốc, không có tác dụng thay thế thuốc chữa bệnh.", price: 220000, stock: 80, unit: "hộp", cert_no: "12345/2025/ĐKSP (demo)", has_vat: true });

  merchant(insurer, {
    kind: "COMPANY", business_name: "Đại lý Bảo hiểm Bình An (demo)", registration_no: "0109999103", tax_code: "0109999103",
    province: "TP. Hồ Chí Minh", ward: "Phường Sài Gòn", lat: 10.78, lng: 106.7,
    licenses: [{ kind: "INSURANCE", number: "ĐL-7890 (demo)", issuer: "Doanh nghiệp bảo hiểm ủy quyền" }],
  });
  product(insurer, { category: "INSURANCE", subcategory: "SUC_KHOE", title: "Bảo hiểm sức khỏe gia đình", description: "Quyền lợi nội trú, ngoại trú. Đăng ký để được tư vấn qua tin nhắn trên sàn.", price: 0, unit: "gói" });
  product(insurer, { category: "INSURANCE", subcategory: "XE", title: "Bảo hiểm vật chất ô tô", description: "Bồi thường sửa chữa chính hãng.", price: 0, unit: "gói" });

  merchant(school, {
    kind: "HOUSEHOLD", business_name: "Trung tâm Học tốt (demo)", registration_no: "01B8-004567", tax_code: "0109999104",
    province: "Hà Nội", ward: "Phường Hoàn Kiếm", lat: 21.03, lng: 105.85,
    licenses: [{ kind: "EDU", number: "GP-HĐGD-321 (demo)", issuer: "Sở GD&ĐT Hà Nội" }],
  });
  product(school, { category: "EDUCATION", subcategory: "ON_THI", title: "Ôn thi vào lớp 10 – Toán, Văn, Anh (3 tháng)", description: "Học online qua lớp trực tuyến của trung tâm.", price: 2400000, unit: "khóa" });
  product(school, { category: "EDUCATION", subcategory: "HSG", title: "Bồi dưỡng học sinh giỏi Toán THCS", price: 3000000, unit: "khóa" });
  product(school, { category: "EDUCATION", subcategory: "NGOAI_NGU", title: "Tiếng Anh giao tiếp cho người đi làm", price: 1800000, unit: "khóa" });
  product(school, { category: "EDUCATION", subcategory: "TIN_HOC", title: "Tin học văn phòng – chứng chỉ ứng dụng CNTT cơ bản", price: 900000, unit: "khóa" });
}

// Tạo lịch sử khớp lệnh ~20 ngày + sổ lệnh chờ để bảng giá/biểu đồ có dữ liệu.
// Mọi giao dịch đều đi qua bộ khớp lệnh thật, sau đó chỉ lùi thời điểm ghi nhận.
function seedMarket(ledger, db, { users, assets }) {
  const ex = ledger.exchange;
  let seed = 20261127;
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  for (const id of Object.values(users)) {
    const d = ex.createDeposit(id, 2_000_000_000);
    ledger.handleBankPayment({ reference_code: d.reference_code, amount: d.amount, bank_txn_id: `SEED-${d.reference_code}` });
  }
  const tick = 10;
  const toTick = (x) => BigInt(Math.max(tick, Math.round(x / tick) * tick));
  const steps = 60;
  const now = Date.now();
  for (const spec of assets) {
    let price = 10000;
    for (let i = 0; i < steps; i++) {
      price = price * (1 + spec.drift + (rnd() - 0.5) * 0.03);
      const p = toTick(price);
      const seller = spec.sellers[i % spec.sellers.length];
      let buyer = spec.buyers[Math.floor(rnd() * spec.buyers.length)];
      if (buyer === seller) buyer = spec.buyers.find((b) => b !== seller);
      const qty = BigInt(50 + Math.floor(rnd() * 400));
      try {
        ex.placeOrder(seller, { asset_id: spec.id, side: "SELL", type: "LIMIT", price: p, quantity: qty });
        ex.placeOrder(buyer, { asset_id: spec.id, side: "BUY", type: "LIMIT", price: p, quantity: qty });
      } catch {
        continue; // ví dụ vượt biên độ: bỏ qua bước này
      }
      const at = new Date(now - (steps - i) * 8 * 3600 * 1000).toISOString().replace("T", " ").slice(0, 19);
      db.run("UPDATE trades SET created_at = ? WHERE id = (SELECT MAX(id) FROM trades)", at);
      db.run("UPDATE price_history SET recorded_at = ? WHERE id = (SELECT MAX(id) FROM price_history)", at);
      price = Number(p);
    }
    // Sổ lệnh chờ: 5 bước giá mỗi bên quanh giá gần nhất
    const asset = db.get("SELECT * FROM assets WHERE id = ?", spec.id);
    const last = Number(ex.lastPrice(asset));
    const band = ex.priceBand(asset);
    for (let k = 1; k <= 5; k++) {
      const ask = toTick(last * (1 + 0.004 * k));
      const bid = toTick(last * (1 - 0.004 * k));
      const s = spec.sellers[k % spec.sellers.length];
      const b = spec.buyers[k % spec.buyers.length];
      const place = (u, side, price, quantity) => {
        try {
          ex.placeOrder(u, { asset_id: spec.id, side, type: "LIMIT", price, quantity });
        } catch {}
      };
      if (ask <= band.ceiling) place(s, "SELL", ask, BigInt(100 * k + Math.floor(rnd() * 200)));
      if (bid >= band.floor && b !== s) place(b, "BUY", bid, BigInt(120 * k + Math.floor(rnd() * 200)));
    }
  }
  db.run("DELETE FROM notifications WHERE title IN ('Nạp tiền thành công')");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { config } = await import("./config.js");
  const { openDb } = await import("./db.js");
  const { createLedger } = await import("./ledger.js");
  const db = openDb(config.dbPath);
  if (db.get("SELECT 1 FROM users LIMIT 1")) {
    console.log("Cơ sở dữ liệu đã có dữ liệu, bỏ qua. Xóa file DB để seed lại:", config.dbPath);
  } else {
    seed(createLedger(db, config), db);
    console.log("Đã seed dữ liệu mẫu vào", config.dbPath);
  }
}
