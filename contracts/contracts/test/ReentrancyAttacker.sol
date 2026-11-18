// SPDX-License-Identifier: MIT
pragma solidity 0.8.38;

import {SealBidAuctionHouse} from "../SealBidAuctionHouse.sol";

/// @title ReentrancyAttacker
/// @notice Test-only contract that misbehaves when it receives ETH.
/// It is never deployed outside the test suite.
contract ReentrancyAttacker {
    enum Mode {
        Accept,
        ReenterRefund,
        ReenterProceeds,
        Reject
    }

    SealBidAuctionHouse public immutable house;
    Mode public mode;
    uint256 public targetAuctionId;
    uint256 public attempts;
    bool public lastAttemptSucceeded;
    bytes public lastError;

    constructor(SealBidAuctionHouse auctionHouse) {
        house = auctionHouse;
    }

    /// @notice Chooses what happens the next time this contract receives ETH.
    function setMode(Mode newMode, uint256 auctionId) external {
        mode = newMode;
        targetAuctionId = auctionId;
    }

    /// @notice Creates an auction with this contract as the seller.
    function createAuction(uint64 commitDeadline, uint64 revealDeadline, uint256 deposit, uint256 reservePrice)
        external
        returns (uint256)
    {
        return house.createAuction(commitDeadline, revealDeadline, deposit, reservePrice, 3600, "Attacker auction");
    }

    /// @notice Commits a bid with this contract as the bidder.
    function commitBid(uint256 auctionId, bytes32 commitment) external payable {
        house.commitBid{value: msg.value}(auctionId, commitment);
    }

    /// @notice Reveals this contract's bid.
    function revealBid(uint256 auctionId, uint256 bidAmount, bytes32 salt) external {
        house.revealBid(auctionId, bidAmount, salt);
    }

    /// @notice Requests this contract's refund.
    function withdrawRefund(uint256 auctionId) external {
        house.withdrawRefund(auctionId);
    }

    /// @notice Requests this contract's seller proceeds.
    function withdrawProceeds() external {
        house.withdrawProceeds();
    }

    /// @notice Tries to call back into the auction house while being paid.
    receive() external payable {
        if (mode == Mode.Accept) return;
        if (mode == Mode.Reject) revert("ETH rejected");

        attempts++;
        bytes memory callData = mode == Mode.ReenterRefund
            ? abi.encodeCall(SealBidAuctionHouse.withdrawRefund, (targetAuctionId))
            : abi.encodeCall(SealBidAuctionHouse.withdrawProceeds, ());
        (bool success, bytes memory returnData) = address(house).call(callData);
        lastAttemptSucceeded = success;
        lastError = returnData;
    }
}
