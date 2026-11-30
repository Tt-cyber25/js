// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Burnable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import {ERC20Pausable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Pausable.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";

/**
 * @title TVNToken – đồng coin của sàn TokenVN (BẢN THỬ NGHIỆM)
 * @notice ERC-20 (chạy được trên Ethereum và BNB Chain dưới dạng BEP-20).
 *  - Tổng cung CỐ ĐỊNH: đúc một lần khi triển khai, KHÔNG có hàm đúc thêm.
 *  - Ai giữ coin đều có thể tự đốt (burn) coin của mình.
 *  - Tạm dừng chuyển khoản khi có sự cố bảo mật (chỉ ví có quyền PAUSER, nên là ví đa chữ ký).
 *  - Hỗ trợ EIP-2612 permit (ký duyệt chi tiêu không tốn phí gas).
 * @dev Chỉ triển khai lên mainnet sau khi có ý kiến pháp lý bằng văn bản và đã kiểm toán hợp đồng.
 */
contract TVNToken is ERC20, ERC20Burnable, ERC20Pausable, ERC20Permit, AccessControl {
    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");

    error ZeroAddress();
    error ZeroSupply();

    constructor(
        string memory name_,
        string memory symbol_,
        uint256 totalSupply_,
        address admin,
        address initialHolder
    ) ERC20(name_, symbol_) ERC20Permit(name_) {
        if (admin == address(0) || initialHolder == address(0)) revert ZeroAddress();
        if (totalSupply_ == 0) revert ZeroSupply();
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(PAUSER_ROLE, admin);
        _mint(initialHolder, totalSupply_);
    }

    function pause() external onlyRole(PAUSER_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(PAUSER_ROLE) {
        _unpause();
    }

    function _update(address from, address to, uint256 value) internal override(ERC20, ERC20Pausable) {
        super._update(from, to, value);
    }
}
