// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {VestingWallet} from "@openzeppelin/contracts/finance/VestingWallet.sol";

/**
 * @title TVNVesting – khóa coin của đội ngũ / nhà đầu tư sớm
 * @notice Coin bị khóa hoàn toàn tới thời điểm `start` (cliff), sau đó mở dần tuyến tính trong `duration` giây.
 *  Người thụ hưởng gọi release(token) để nhận phần đã mở khóa. Không ai rút sớm được, kể cả người triển khai.
 */
contract TVNVesting is VestingWallet {
    constructor(address beneficiary, uint64 start, uint64 duration) VestingWallet(beneficiary, start, duration) {}
}
