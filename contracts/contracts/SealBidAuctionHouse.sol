// SPDX-License-Identifier: MIT
pragma solidity 0.8.38;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title SealBidAuctionHouse
/// @notice Step 1 placeholder. It proves that the compiler and OpenZeppelin
/// are set up correctly. The auction logic is added in Step 2.
contract SealBidAuctionHouse is ReentrancyGuard {
    /// @notice Number of auctions created so far.
    uint256 public auctionCount;
}
