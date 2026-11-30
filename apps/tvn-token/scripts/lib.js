// Logic triển khai dùng chung cho script deploy và test.
const fs = require("node:fs");
const path = require("node:path");

const MAINNETS = new Set([1n, 56n]);
const MONTH = 30n * 24n * 3600n;

function loadAllocation(file = path.join(__dirname, "..", "config", "allocation.json")) {
  const cfg = JSON.parse(fs.readFileSync(file, "utf8"));
  const sum = cfg.allocations.reduce((s, a) => s + a.percent, 0);
  if (sum !== 100) throw new Error(`Tổng phân bổ phải bằng 100%, hiện là ${sum}%`);
  return cfg;
}

/**
 * Triển khai TVNToken + các hợp đồng khóa coin và chia coin theo allocation.json.
 * @param {*} hre Hardhat runtime
 * @param {{ env?: Record<string,string>, now?: bigint, log?: (s: string) => void }} opts
 */
async function deployAll(hre, { env = process.env, now, log = console.log } = {}) {
  const { ethers, network } = hre;
  const [deployer] = await ethers.getSigners();
  const chainId = (await ethers.provider.getNetwork()).chainId;
  const isMainnet = MAINNETS.has(chainId);
  if (isMainnet && env.ALLOW_MAINNET !== "YES_LEGAL_APPROVED") {
    throw new Error("Từ chối triển khai lên MAINNET: cần ý kiến pháp lý bằng văn bản + báo cáo kiểm toán, rồi đặt ALLOW_MAINNET=YES_LEGAL_APPROVED.");
  }
  const cfg = loadAllocation(env.ALLOCATION_FILE);
  const pick = (name) => {
    const v = env[name];
    if (v) return ethers.getAddress(v);
    if (isMainnet) throw new Error(`Mainnet bắt buộc khai báo ${name} (nên là ví đa chữ ký)`);
    return deployer.address; // testnet: mặc định gửi về ví triển khai
  };
  const admin = pick("ADMIN_ADDRESS");
  const total = ethers.parseUnits(cfg.total_supply, 18);

  log(`Mạng: ${network.name} (chainId ${chainId}) · ví triển khai ${deployer.address}`);
  const Token = await ethers.getContractFactory("TVNToken");
  const token = await Token.deploy(cfg.name, cfg.symbol, total, admin, deployer.address);
  await token.waitForDeployment();
  const tokenAddr = await token.getAddress();
  log(`TVNToken: ${tokenAddr}`);

  const start = now ?? BigInt((await ethers.provider.getBlock("latest")).timestamp);
  const out = { network: network.name, chainId: chainId.toString(), token: tokenAddr, admin, total_supply: cfg.total_supply, allocations: [] };
  for (const a of cfg.allocations) {
    const amount = (total * BigInt(a.percent)) / 100n;
    const beneficiary = pick(a.address_env);
    let holder = beneficiary;
    let vesting = null;
    if (a.vesting) {
      const Vesting = await ethers.getContractFactory("TVNVesting");
      const vStart = start + BigInt(a.vesting.cliff_months) * MONTH;
      const vDuration = BigInt(a.vesting.duration_months) * MONTH;
      const v = await Vesting.deploy(beneficiary, vStart, vDuration);
      await v.waitForDeployment();
      holder = await v.getAddress();
      vesting = { contract: holder, start: vStart.toString(), duration: vDuration.toString() };
    }
    if (holder !== deployer.address) await (await token.transfer(holder, amount)).wait();
    out.allocations.push({ key: a.key, label: a.label, percent: a.percent, amount: ethers.formatUnits(amount, 18), beneficiary, holder, vesting });
    log(`  ${a.key.padEnd(10)} ${String(a.percent).padStart(3)}% → ${holder}${vesting ? " (hợp đồng khóa)" : ""}`);
  }
  return { token, out };
}

module.exports = { deployAll, loadAllocation, MONTH };
