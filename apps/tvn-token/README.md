# TVN – đồng coin của sàn TokenVN (bản chuẩn bị, chỉ chạy testnet)

> ⚠️ **Chỉ triển khai lên mạng thử nghiệm (testnet), nơi coin không có giá trị thật.** Phát hành hoặc bán coin cho công chúng khi chưa có giấy phép có thể vi phạm pháp luật Việt Nam. Script triển khai **tự từ chối mainnet** cho tới khi đặt `ALLOW_MAINNET=YES_LEGAL_APPROVED`. Chỉ đặt biến này sau khi có ý kiến pháp lý bằng văn bản và báo cáo kiểm toán hợp đồng. Xem [docs/PHAP_LY.md](docs/PHAP_LY.md).

## Có gì trong thư mục này

| File | Nội dung |
|---|---|
| `contracts/TVNToken.sol` | Coin ERC-20 (trên BNB Chain gọi là BEP-20). Tổng cung cố định 1 tỷ, **không đúc thêm được**, người giữ tự đốt được, tạm dừng khẩn cấp, permit EIP-2612. Dùng thư viện OpenZeppelin 5. |
| `contracts/TVNVesting.sol` | Hợp đồng khóa coin của đội ngũ / nhà đầu tư: khóa hẳn tới hết thời gian cliff, sau đó mở dần. |
| `config/allocation.json` | Tỷ lệ phân bổ **mẫu**: cộng đồng 30%, hệ sinh thái 20%, thanh khoản 10%, dự trữ 15%, đội ngũ 15% (khóa 12 tháng + mở dần 36 tháng), nhà đầu tư 10% (khóa 6 + mở dần 24). Sửa file này để đổi phân bổ. |
| `scripts/deploy.js` | Triển khai coin, tạo hợp đồng khóa và chia coin theo phân bổ, lưu địa chỉ vào `deployments/<mạng>.json`, in sẵn lệnh xác minh mã nguồn. |
| `test/` | 6 test: tổng cung, tạm dừng, đốt, permit, lịch mở khóa, chặn mainnet. |
| `docs/WHITEPAPER_NHAP.md` | Bản nháp whitepaper để làm việc với luật sư và đối tác. |
| `docs/PHAP_LY.md` | Danh sách việc pháp lý và kỹ thuật bắt buộc trước khi phát hành thật hoặc niêm yết. |

## Chạy thử trên máy (không cần mạng blockchain)

```bash
cd apps/tvn-token
npm install
npm test
npm run deploy:local
```

## Triển khai lên BNB Smart Chain Testnet

1. Tạo **một ví riêng chỉ dùng cho testnet** (ví dụ trong MetaMask) và lấy khóa riêng (private key). Không dùng ví có tiền thật.
2. Xin BNB testnet miễn phí ở faucet chính thức của BNB Chain để trả phí gas.
3. Đặt biến môi trường. Không ghi khóa vào file trong repo. Trên PowerShell:
   ```powershell
   $env:DEPLOYER_PRIVATE_KEY = "0x..."    # khóa ví testnet
   $env:ADMIN_ADDRESS = "0x..."           # (tuỳ chọn) ví quản trị, nên là ví đa chữ ký Safe
   ```
   Các ví nhận phân bổ (`COMMUNITY_ADDRESS`, `ECOSYSTEM_ADDRESS`, `LIQUIDITY_ADDRESS`, `TREASURY_ADDRESS`, `TEAM_ADDRESS`, `INVESTORS_ADDRESS`) không bắt buộc trên testnet. Nếu bỏ trống, coin gửi về ví triển khai.
4. Triển khai:
   ```bash
   npm run deploy:bsc-testnet
   ```
5. (Tùy chọn) Xác minh mã nguồn trên BscScan: tạo API key Etherscan (một key dùng được cho cả BscScan), đặt `$env:ETHERSCAN_API_KEY`, rồi chạy các lệnh `npx hardhat verify …` mà script in ra.
6. Thêm coin vào MetaMask bằng địa chỉ trong `deployments/bscTestnet.json` để xem số dư.

Muốn dùng Ethereum Sepolia thì chạy `npm run deploy:sepolia` (cần ETH Sepolia từ faucet).

## Khi đã có giấy phép (mainnet)

- Mọi địa chỉ nhận phân bổ và `ADMIN_ADDRESS` **bắt buộc** khai báo. Nên dùng ví đa chữ ký (Safe), ví dụ cần 3/5 chữ ký.
- Thuê đơn vị **kiểm toán hợp đồng** độc lập, kể cả khi đã dùng OpenZeppelin.
- Chuyển quyền `PAUSER_ROLE` sang ví đa chữ ký, sau đó cân nhắc từ bỏ quyền quản trị để chứng minh không ai can thiệp được.
- `ALLOW_MAINNET=YES_LEGAL_APPROVED npm run deploy:...` với mạng `bsc` hoặc `ethereum` đã khai báo trong `hardhat.config.js`.

## Ghi chú kỹ thuật

Hardhat dùng trình biên dịch `solc` 0.8.24 lấy từ npm (solcjs), nên không cần tải từ binaries.soliditylang.org.
