// Chạy: npm run deploy:bsc-testnet  (xem README.md để biết biến môi trường cần đặt)
const fs = require("node:fs");
const path = require("node:path");
const hre = require("hardhat");
const { deployAll } = require("./lib");

async function main() {
  const { out } = await deployAll(hre);
  const dir = path.join(__dirname, "..", "deployments");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${hre.network.name}.json`);
  fs.writeFileSync(file, `${JSON.stringify(out, null, 2)}\n`);
  console.log(`\nĐã lưu địa chỉ hợp đồng vào ${file}`);
  if (hre.network.name !== "hardhat") {
    const cfg = require("../config/allocation.json");
    console.log("\nXác minh mã nguồn trên BscScan/Etherscan (cần ETHERSCAN_API_KEY):");
    console.log(`npx hardhat verify --network ${hre.network.name} ${out.token} "${cfg.name}" "${cfg.symbol}" ${hre.ethers.parseUnits(cfg.total_supply, 18)} ${out.admin} <địa-chỉ-ví-triển-khai>`);
    for (const a of out.allocations.filter((x) => x.vesting)) {
      console.log(`npx hardhat verify --network ${hre.network.name} ${a.vesting.contract} ${a.beneficiary} ${a.vesting.start} ${a.vesting.duration}`);
    }
  }
}

main().catch((e) => {
  console.error(e.message || e);
  process.exitCode = 1;
});
