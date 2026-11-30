const { expect } = require("chai");
const hre = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-toolbox/network-helpers");
const { deployAll, MONTH } = require("../scripts/lib");

const { ethers } = hre;
const quiet = () => {};

describe("TVNToken", () => {
  async function setup() {
    const [deployer, admin, alice, bob, team] = await ethers.getSigners();
    const env = { ADMIN_ADDRESS: admin.address, TEAM_ADDRESS: team.address, COMMUNITY_ADDRESS: alice.address };
    const { token, out } = await deployAll(hre, { env, log: quiet });
    return { token, out, deployer, admin, alice, bob, team };
  }

  it("tổng cung cố định 1 tỷ, chia đúng tỷ lệ, không có hàm đúc thêm", async () => {
    const { token, out, alice } = await setup();
    expect(await token.totalSupply()).to.equal(ethers.parseUnits("1000000000", 18));
    expect(await token.balanceOf(alice.address)).to.equal(ethers.parseUnits("300000000", 18)); // 30% cộng đồng
    expect(token.mint).to.equal(undefined);
    const sum = out.allocations.reduce((s, a) => s + Number(a.amount), 0);
    expect(sum).to.equal(1_000_000_000);
  });

  it("chỉ ví quản trị được tạm dừng; khi dừng thì không chuyển được", async () => {
    const { token, admin, alice, bob } = await setup();
    await expect(token.connect(alice).pause()).to.be.revertedWithCustomError(token, "AccessControlUnauthorizedAccount");
    await token.connect(admin).pause();
    await expect(token.connect(alice).transfer(bob.address, 1n)).to.be.revertedWithCustomError(token, "EnforcedPause");
    await token.connect(admin).unpause();
    await token.connect(alice).transfer(bob.address, 5n);
    expect(await token.balanceOf(bob.address)).to.equal(5n);
  });

  it("người giữ tự đốt coin → tổng cung giảm", async () => {
    const { token, alice } = await setup();
    const before = await token.totalSupply();
    await token.connect(alice).burn(ethers.parseUnits("1000", 18));
    expect(await token.totalSupply()).to.equal(before - ethers.parseUnits("1000", 18));
  });

  it("permit (EIP-2612): ký duyệt chi tiêu không cần gửi giao dịch", async () => {
    const { token, alice, bob } = await setup();
    const value = ethers.parseUnits("10", 18);
    const deadline = (await time.latest()) + 3600;
    const { chainId } = await ethers.provider.getNetwork();
    const domain = { name: await token.name(), version: "1", chainId, verifyingContract: await token.getAddress() };
    const types = { Permit: [ { name: "owner", type: "address" }, { name: "spender", type: "address" }, { name: "value", type: "uint256" }, { name: "nonce", type: "uint256" }, { name: "deadline", type: "uint256" } ] };
    const sig = ethers.Signature.from(await alice.signTypedData(domain, types, { owner: alice.address, spender: bob.address, value, nonce: 0n, deadline }));
    await token.permit(alice.address, bob.address, value, deadline, sig.v, sig.r, sig.s);
    expect(await token.allowance(alice.address, bob.address)).to.equal(value);
  });

  it("coin đội ngũ bị khóa 12 tháng rồi mở dần trong 36 tháng", async () => {
    const { token, out, team } = await setup();
    const t = out.allocations.find((a) => a.key === "team");
    const vesting = await ethers.getContractAt("TVNVesting", t.vesting.contract);
    const addr = await token.getAddress();
    const total = ethers.parseUnits("150000000", 18);
    expect(await token.balanceOf(t.vesting.contract)).to.equal(total);
    expect(await vesting["releasable(address)"](addr)).to.equal(0n);
    await time.increase(Number(12n * MONTH) - 100); // chưa hết thời gian khóa
    expect(await vesting["releasable(address)"](addr)).to.equal(0n);
    await time.increase(Number(18n * MONTH) + 100); // nửa chặng mở khóa
    await vesting["release(address)"](addr);
    const got = await token.balanceOf(team.address);
    expect(got).to.be.closeTo(total / 2n, total / 1000n);
    await time.increase(Number(36n * MONTH));
    await vesting["release(address)"](addr);
    expect(await token.balanceOf(team.address)).to.equal(total);
  });

  it("từ chối triển khai mainnet khi chưa có xác nhận pháp lý", async () => {
    const fake = { ...hre, ethers: { ...ethers, provider: { getNetwork: async () => ({ chainId: 56n }), getBlock: ethers.provider.getBlock.bind(ethers.provider) } } };
    let err;
    try {
      await deployAll(fake, { env: {}, log: quiet });
    } catch (e) {
      err = e;
    }
    expect(err?.message).to.match(/Từ chối triển khai lên MAINNET/);
  });
});
