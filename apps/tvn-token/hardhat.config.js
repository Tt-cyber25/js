require("@nomicfoundation/hardhat-toolbox");
const { subtask } = require("hardhat/config");
const { TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD } = require("hardhat/builtin-tasks/task-names");

// Dùng trình biên dịch solc từ npm (solcjs) thay vì tải từ binaries.soliditylang.org:
// chạy được cả ở mạng chặn máy chủ đó, và cố định đúng phiên bản 0.8.24.
subtask(TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD, async (args, _hre, runSuper) => {
  const solc = require("solc");
  if (args.solcVersion === "0.8.24" && solc.version().startsWith("0.8.24")) {
    return { compilerPath: require.resolve("solc/soljson.js"), isSolcJs: true, version: args.solcVersion, longVersion: solc.version().replace(".Emscripten.clang", "") };
  }
  return runSuper();
});

// Khóa ví triển khai đọc từ biến môi trường, KHÔNG BAO GIỜ ghi vào file hay commit lên git.
const accounts = process.env.DEPLOYER_PRIVATE_KEY ? [process.env.DEPLOYER_PRIVATE_KEY] : [];

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: { version: "0.8.24", settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: "cancun" } },
  networks: {
    // Mạng thử nghiệm (coin không có giá trị thật)
    bscTestnet: { url: process.env.BSC_TESTNET_RPC || "https://data-seed-prebsc-1-s1.bnbchain.org:8545", chainId: 97, accounts },
    sepolia: { url: process.env.SEPOLIA_RPC || "https://ethereum-sepolia-rpc.publicnode.com", chainId: 11155111, accounts },
    // Mạng thật: script deploy từ chối chạy nếu chưa đặt ALLOW_MAINNET=YES_LEGAL_APPROVED
    bsc: { url: process.env.BSC_RPC || "https://bsc-dataseed.bnbchain.org", chainId: 56, accounts },
    ethereum: { url: process.env.ETHEREUM_RPC || "https://ethereum-rpc.publicnode.com", chainId: 1, accounts },
  },
  etherscan: { apiKey: process.env.ETHERSCAN_API_KEY || "" },
  sourcify: { enabled: false },
};
