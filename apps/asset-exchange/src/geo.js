// Địa bàn hành chính & khoảng cách. Chỉ công khai tới cấp xã/phường; tọa độ làm tròn 0,01° (~1 km)
// để lọc theo bán kính mà không lộ vị trí chính xác (số nhà).
import { HttpError } from "./auth.js";
import { normalizeForScan } from "./social.js";

// 34 đơn vị hành chính cấp tỉnh (sau sắp xếp 2025). Vẫn chấp nhận tên tỉnh/huyện cũ người dùng nhập.
export const PROVINCES = [
  "Hà Nội", "Huế", "Hải Phòng", "Đà Nẵng", "TP. Hồ Chí Minh", "Cần Thơ",
  "Cao Bằng", "Điện Biên", "Lai Châu", "Lạng Sơn", "Sơn La", "Quảng Ninh", "Thanh Hóa", "Nghệ An", "Hà Tĩnh",
  "Tuyên Quang", "Lào Cai", "Thái Nguyên", "Phú Thọ", "Bắc Ninh", "Hưng Yên", "Ninh Bình", "Quảng Trị",
  "Quảng Ngãi", "Gia Lai", "Khánh Hòa", "Lâm Đồng", "Đắk Lắk", "Đồng Nai", "Tây Ninh", "Vĩnh Long",
  "Đồng Tháp", "Cà Mau", "An Giang",
];

export const ASSET_GEO_COLUMNS = { province: "TEXT", district: "TEXT", ward: "TEXT", lat_e2: "INTEGER", lng_e2: "INTEGER" };

const fold = (s) => normalizeForScan(s).replace(/\s+/g, " ").trim();
export const sameText = (a, b) => fold(a).includes(fold(b));

function unit(value, name) {
  const s = String(value ?? "").trim();
  if (!s) return "";
  if (s.length > 100) throw new HttpError(400, `${name} quá dài`);
  return s;
}

/** Chuẩn hóa địa bàn: tỉnh/TP, huyện/quận (tùy chọn, địa chỉ cũ), xã/phường; tọa độ gần đúng. */
export function parseGeo(input) {
  const province = unit(input.province, "Tỉnh/thành phố");
  const district = unit(input.district, "Quận/huyện");
  const ward = unit(input.ward, "Xã/phường");
  let lat_e2 = null;
  let lng_e2 = null;
  if (input.lat !== undefined && input.lat !== null && input.lat !== "" && input.lng !== undefined && input.lng !== "") {
    const lat = Number(input.lat);
    const lng = Number(input.lng);
    // Giới hạn trong lãnh thổ Việt Nam (kể cả biển đảo)
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < 7 || lat > 24 || lng < 102 || lng > 118) {
      throw new HttpError(400, "Tọa độ không hợp lệ");
    }
    lat_e2 = Math.round(lat * 100);
    lng_e2 = Math.round(lng * 100);
  }
  return { province, district, ward, lat_e2, lng_e2 };
}

export const geoLabel = (a) => [a.ward, a.district, a.province].filter(Boolean).join(", ");

export function distanceKm(lat1, lng1, lat2, lng2) {
  const r = (d) => (d * Math.PI) / 180;
  const a = Math.sin(r(lat2 - lat1) / 2) ** 2 + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lng2 - lng1) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
}
