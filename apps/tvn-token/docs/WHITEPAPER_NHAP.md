# Whitepaper (BẢN NHÁP) – TVN, đồng coin hệ sinh thái TokenVN

> Bản nháp để thảo luận nội bộ và với luật sư. **Không phải tài liệu chào bán.** Không gửi cho nhà đầu tư, không đăng công khai khi chưa được luật sư duyệt. Mọi số liệu là giả định.

## 1. Bối cảnh
TokenVN là nền tảng số hóa và giao dịch chia nhỏ tài sản thực (bất động sản, sáng chế, công nghệ, sở hữu trí tuệ, tác phẩm, đồ cổ) qua công ty SPV và tài khoản phong tỏa ngân hàng. Nền tảng có thêm Chợ hàng hóa & dịch vụ, cộng đồng, live và họp chợ.

## 2. TVN là gì / không phải là gì
- TVN là **token tiện ích** (utility token) của hệ sinh thái TokenVN, phát hành theo chuẩn ERC-20/BEP-20.
- TVN **không phải** cổ phần của công ty, **không** cho quyền chia lợi nhuận hay cổ tức, **không** cho quyền biểu quyết ở công ty, **không** cam kết mua lại.
- TVN **không phải** tiền và **không** dùng làm phương tiện thanh toán thay VND.
- Token tài sản trên TokenVN (đại diện quyền sở hữu tài sản qua SPV) là sản phẩm **khác hoàn toàn** TVN.

> ⚖️ Luật sư cần xác nhận cách thiết kế quyền lợi dưới đây không làm TVN bị coi là chứng khoán.

## 3. Công dụng dự kiến (cần thẩm định pháp lý)
| Công dụng | Mô tả |
|---|---|
| Giảm phí | Trả phí giao dịch / phí Chợ bằng TVN được giảm giá |
| Ưu tiên hiển thị | Đẩy nổi bật sản phẩm, ưu tiên khung giờ phát live, họp chợ |
| Hạng thành viên | Giữ TVN đạt mức nhất định để mở hạng thành viên (hạn mức, hỗ trợ) |
| Thưởng hệ sinh thái | Thưởng người dùng đóng góp (bán hàng uy tín, giới thiệu hợp lệ) |
| Chuyển đổi điểm TVP | Nếu luật cho phép: đổi điểm thưởng TVP tích lũy sang TVN theo tỷ lệ công bố trước |

## 4. Thông số
| | |
|---|---|
| Tên / Ký hiệu | TokenVN Coin / TVN (tạm) |
| Chuẩn | ERC-20 (Ethereum), BEP-20 (BNB Chain) |
| Tổng cung | 1.000.000.000 TVN, **cố định**, không có hàm đúc thêm |
| Đốt | Người giữ tự đốt; có thể dùng một phần phí sàn để mua lại và đốt (cần thẩm định pháp lý) |
| Tạm dừng khẩn cấp | Có, do ví đa chữ ký nắm; công bố chính sách sử dụng |

## 5. Phân bổ (mẫu)
| Nhóm | % | Khóa |
|---|---|---|
| Cộng đồng & thưởng người dùng | 30 | Phát dần theo chương trình |
| Hệ sinh thái & đối tác | 20 | Theo hợp đồng đối tác |
| Thanh khoản | 10 | Ví đa chữ ký |
| Dự trữ công ty | 15 | Ví đa chữ ký, công bố định kỳ |
| Đội ngũ | 15 | Khóa 12 tháng, mở dần 36 tháng (hợp đồng TVNVesting) |
| Nhà đầu tư chiến lược | 10 | Khóa 6 tháng, mở dần 24 tháng |

## 6. Lộ trình
1. **Giai đoạn 0 (hiện tại):** điểm thưởng TVP trong app, không giá trị tiền tệ; coin chạy thử trên testnet.
2. **Giai đoạn 1:** ý kiến pháp lý; chọn khung pháp lý (thí điểm tài sản mã hóa tại Việt Nam hoặc pháp nhân nước ngoài); kiểm toán hợp đồng.
3. **Giai đoạn 2:** phát hành theo giấy phép, KYC/AML người mua, công bố thông tin.
4. **Giai đoạn 3:** niêm yết sàn được cấp phép, sau đó nộp hồ sơ lên các sàn quốc tế (Binance…). Các sàn này tự thẩm định và có thể từ chối.

## 7. Rủi ro (bắt buộc công bố)
- Pháp lý thay đổi; TVN có thể không được phép phát hành hoặc giao dịch ở một số nơi, kể cả Việt Nam.
- Giá biến động mạnh, có thể mất toàn bộ giá trị. **Không có cam kết lợi nhuận hay cam kết niêm yết.**
- Rủi ro kỹ thuật: lỗi hợp đồng, mất khóa ví, tấn công.
- Rủi ro phụ thuộc vào hoạt động của nền tảng TokenVN.

## 8. Minh bạch
- Mã nguồn hợp đồng công khai và được xác minh trên BscScan/Etherscan.
- Địa chỉ các ví phân bổ công khai; báo cáo định kỳ số dư quỹ dự trữ và thanh khoản.
