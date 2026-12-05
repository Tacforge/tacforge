// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {ERC20} from "solady/tokens/ERC20.sol";

/// @title Test TAC (tTAC): a Sepolia-only stand-in for TAC. NOT TAC. It has no value and no link to Tacit's TAC.
/// @notice Anyone can take 100 tTAC from the faucet once an hour, so anyone can try minting and trading on the
///         TacForge Sepolia demo. There is no owner, no admin and no other way to create tTAC.
/// @dev Testnet only. Never deploy to mainnet. 18 decimals, like TAC; registered in the Sepolia Tacit pool with the
///      same unit scale (1e10) as TAC on mainnet.
contract TestTac is ERC20 {
    uint256 public constant FAUCET_AMOUNT = 100e18;
    uint256 public constant FAUCET_COOLDOWN = 1 hours;

    mapping(address => uint256) public lastFaucet;

    error FaucetCooldown(uint256 availableAt);

    event Faucet(address indexed to, uint256 amount);

    function name() public pure override returns (string memory) {
        return "Test TAC (Sepolia testnet, no value)";
    }

    function symbol() public pure override returns (string memory) {
        return "tTAC";
    }

    /// @notice Sends 100 tTAC to the caller. Once per hour per address.
    function faucet() external {
        uint256 next = lastFaucet[msg.sender] + FAUCET_COOLDOWN;
        if (lastFaucet[msg.sender] != 0 && block.timestamp < next) revert FaucetCooldown(next);
        lastFaucet[msg.sender] = block.timestamp;
        _mint(msg.sender, FAUCET_AMOUNT);
        emit Faucet(msg.sender, FAUCET_AMOUNT);
    }
}
