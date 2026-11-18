// SPDX-License-Identifier: MIT
pragma solidity 0.8.38;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title SealBidAuctionHouse
/// @notice Runs many sealed-bid auctions. Bidders first commit a salted hash of
/// their bid with a fixed deposit, then reveal the bid after bidding has closed.
/// The highest eligible bid wins, and a tie goes to the lower bidder address.
///
/// @dev Collusion resistance in SealBid means exactly the following.
///
/// Guarantees:
/// 1. No early visibility: only a salted hash is on-chain before a bidder's own
///    reveal transaction, so no party can read that bid from the chain earlier.
/// 2. No copying or replaying: the hash binds the chain, contract, auction and
///    bidder, so a commitment cannot be reused by someone else or somewhere else.
/// 3. No influence through ordering: ties go to the lower address, so a miner
///    cannot decide a tie by ordering transactions.
/// 4. No silent manipulation by an auctioneer: no auctioneer can alter bids or
///    the computed result, and anyone can recompute the winner from public events.
///
/// Not guaranteed:
/// - Bidders agreeing on prices off-chain before they commit.
/// - A seller bidding through a second address. Forfeited and defaulted deposits
///   go to the seller, so this can influence or effectively cancel an auction.
/// - A miner censoring reveal transactions.
contract SealBidAuctionHouse is ReentrancyGuard {
    /// @notice Longest allowed auction description, in bytes.
    uint256 public constant MAX_DESCRIPTION_BYTES = 256;

    /// @notice Most bidders that one claimForfeits call can process.
    uint256 public constant MAX_FORFEIT_BATCH = 100;

    /// @notice Stored result of an auction.
    enum Status {
        Open,
        NoWinner,
        AwaitingPayment,
        Paid,
        Defaulted
    }

    /// @notice Current stage of an auction, derived from its status and the time.
    enum Phase {
        Commit,
        Reveal,
        AwaitingFinalize,
        AwaitingPayment,
        PaymentOverdue,
        Paid,
        Defaulted,
        NoWinner
    }

    /// @notice All stored data for one auction.
    /// @dev highestBidder and highestBid become the winner and the winning bid
    /// at finalize, because no reveal is possible after the reveal deadline.
    struct Auction {
        address seller;
        uint64 commitDeadline;
        Status status;
        address highestBidder;
        uint64 revealDeadline;
        uint64 paymentWindow;
        uint64 finalizedAt;
        uint256 deposit;
        uint256 reservePrice;
        uint256 highestBid;
        string description;
    }

    /// @notice All stored data for one bidder in one auction.
    struct Bid {
        bytes32 commitment;
        uint256 amount;
        bool revealed;
        bool refunded;
        bool forfeited;
    }

    /// @notice Number of auctions created. Auction IDs start at 1.
    uint256 public auctionCount;

    /// @notice ETH credited to each seller and available to withdraw.
    mapping(address seller => uint256 amount) public proceeds;

    mapping(uint256 auctionId => Auction) private auctions;
    mapping(uint256 auctionId => mapping(address bidder => Bid)) private bids;

    /// @notice A new auction was created.
    event AuctionCreated(
        uint256 indexed auctionId,
        address indexed seller,
        uint64 commitDeadline,
        uint64 revealDeadline,
        uint256 deposit,
        uint256 reservePrice,
        uint64 paymentWindow,
        string description
    );
    /// @notice A bidder placed or replaced a commitment.
    event BidCommitted(uint256 indexed auctionId, address indexed bidder, bytes32 commitment, bool replaced);
    /// @notice A bidder revealed a bid that matches their commitment.
    event BidRevealed(uint256 indexed auctionId, address indexed bidder, uint256 amount, bool becameHighest);
    /// @notice An auction was finalized. The winner is address(0) if nobody won.
    event AuctionFinalized(uint256 indexed auctionId, address indexed winner, uint256 winningBid);
    /// @notice The winner paid the rest of the winning bid.
    event WinnerPaid(uint256 indexed auctionId, address indexed winner, uint256 amountPaid);
    /// @notice The winner missed the payment window and lost the deposit.
    event WinnerDefaulted(uint256 indexed auctionId, address indexed winner, uint256 depositForfeited);
    /// @notice A valid revealer who did not win took back their deposit.
    event RefundWithdrawn(uint256 indexed auctionId, address indexed bidder, uint256 amount);
    /// @notice The seller claimed the deposit of a bidder who never revealed.
    event ForfeitClaimed(uint256 indexed auctionId, address indexed bidder, uint256 amount);
    /// @notice A seller withdrew credited proceeds.
    event ProceedsWithdrawn(address indexed seller, uint256 amount);

    /// @notice The auction ID does not exist.
    error AuctionNotFound();
    /// @notice The deadlines do not satisfy now < commitDeadline < revealDeadline.
    error InvalidDeadlines();
    /// @notice The deposit must be greater than zero.
    error InvalidDeposit();
    /// @notice The payment window must be greater than zero.
    error InvalidPaymentWindow();
    /// @notice The description is longer than MAX_DESCRIPTION_BYTES.
    error DescriptionTooLong();
    /// @notice The commit deadline has passed.
    error CommitPhaseOver();
    /// @notice The seller cannot bid in their own auction.
    error SellerCannotBid();
    /// @notice A commitment cannot be zero.
    error InvalidCommitment();
    /// @notice The ETH sent with a commit is not the required amount.
    error IncorrectDeposit(uint256 expected, uint256 received);
    /// @notice The reveal phase has not started.
    error RevealNotStarted();
    /// @notice The reveal deadline has passed.
    error RevealPhaseOver();
    /// @notice The caller has no commitment in this auction.
    error NoCommitment();
    /// @notice The caller has already revealed.
    error AlreadyRevealed();
    /// @notice The bid and salt do not match the caller's commitment.
    error InvalidReveal();
    /// @notice The reveal deadline has not passed yet.
    error RevealNotOver();
    /// @notice The auction has already been finalized.
    error AlreadyFinalized();
    /// @notice The auction has not been finalized yet.
    error NotFinalized();
    /// @notice The auction is not waiting for the winner to pay.
    error NoPaymentDue();
    /// @notice Only the winner can do this.
    error NotWinner();
    /// @notice The payment window has closed.
    error PaymentWindowOver();
    /// @notice The payment window is still open.
    error PaymentWindowOpen();
    /// @notice The ETH sent is not winningBid minus deposit.
    error IncorrectPayment(uint256 expected, uint256 received);
    /// @notice The caller did not reveal a bid in this auction.
    error NotRevealed();
    /// @notice The winner's deposit is part of the sale and cannot be refunded.
    error WinnerCannotRefund();
    /// @notice The caller's deposit has already been refunded.
    error AlreadyRefunded();
    /// @notice Only the seller can do this.
    error NotSeller();
    /// @notice The list is longer than MAX_FORFEIT_BATCH.
    error TooManyBidders();
    /// @notice The caller has nothing to withdraw.
    error NothingToWithdraw();
    /// @notice Sending ETH to the caller failed.
    error TransferFailed();

    /// @notice Creates an auction with the caller as the seller.
    /// @dev Checks now < commitDeadline < revealDeadline, deposit > 0,
    /// paymentWindow > 0 and the description length. The reserve can be zero.
    /// @param commitDeadline Last timestamp at which bids can be committed (T1).
    /// @param revealDeadline Last timestamp at which bids can be revealed (T2).
    /// @param deposit Fixed deposit in wei, the same for every bidder.
    /// @param reservePrice Minimum winning bid in wei.
    /// @param paymentWindow Seconds the winner has to pay after finalize.
    /// @param description Short text describing the item.
    /// @return auctionId The ID of the new auction.
    function createAuction(
        uint64 commitDeadline,
        uint64 revealDeadline,
        uint256 deposit,
        uint256 reservePrice,
        uint64 paymentWindow,
        string calldata description
    ) external returns (uint256 auctionId) {
        if (block.timestamp >= commitDeadline || commitDeadline >= revealDeadline) revert InvalidDeadlines();
        if (deposit == 0) revert InvalidDeposit();
        if (paymentWindow == 0) revert InvalidPaymentWindow();
        if (bytes(description).length > MAX_DESCRIPTION_BYTES) revert DescriptionTooLong();

        auctionId = ++auctionCount;
        Auction storage auction = auctions[auctionId];
        auction.seller = msg.sender;
        auction.commitDeadline = commitDeadline;
        auction.revealDeadline = revealDeadline;
        auction.paymentWindow = paymentWindow;
        auction.deposit = deposit;
        auction.reservePrice = reservePrice;
        auction.description = description;

        emit AuctionCreated(
            auctionId, msg.sender, commitDeadline, revealDeadline, deposit, reservePrice, paymentWindow, description
        );
    }

    /// @notice Places a commitment, or replaces the caller's earlier commitment.
    /// @dev Allowed while now <= commitDeadline. The seller cannot bid and the
    /// commitment cannot be zero. A first commit must send exactly the deposit,
    /// because a variable amount would leak the bid. A replacement must send 0.
    /// @param auctionId The auction to bid in.
    /// @param commitment The value returned by computeCommitment for this bid.
    function commitBid(uint256 auctionId, bytes32 commitment) external payable {
        Auction storage auction = _getAuction(auctionId);
        if (block.timestamp > auction.commitDeadline) revert CommitPhaseOver();
        if (msg.sender == auction.seller) revert SellerCannotBid();
        if (commitment == bytes32(0)) revert InvalidCommitment();

        Bid storage bid = bids[auctionId][msg.sender];
        bool replaced = bid.commitment != bytes32(0);
        uint256 expected = replaced ? 0 : auction.deposit;
        if (msg.value != expected) revert IncorrectDeposit(expected, msg.value);

        bid.commitment = commitment;
        emit BidCommitted(auctionId, msg.sender, commitment, replaced);
    }

    /// @notice Reveals the caller's bid and updates the running highest bid.
    /// @dev Allowed while commitDeadline < now <= revealDeadline, once per bidder.
    /// A wrong bid or salt reverts, so nothing changes and the bidder can retry.
    /// A bid can win only if it is at least max(reservePrice, deposit). A lower
    /// bid is still a valid reveal, so its deposit can be refunded.
    /// @param auctionId The auction the bid belongs to.
    /// @param bidAmount The bid in wei.
    /// @param salt The secret 32-byte value used in the commitment.
    function revealBid(uint256 auctionId, uint256 bidAmount, bytes32 salt) external {
        Auction storage auction = _getAuction(auctionId);
        if (block.timestamp <= auction.commitDeadline) revert RevealNotStarted();
        if (block.timestamp > auction.revealDeadline) revert RevealPhaseOver();

        Bid storage bid = bids[auctionId][msg.sender];
        if (bid.commitment == bytes32(0)) revert NoCommitment();
        if (bid.revealed) revert AlreadyRevealed();
        if (computeCommitment(auctionId, msg.sender, bidAmount, salt) != bid.commitment) revert InvalidReveal();

        bid.revealed = true;
        bid.amount = bidAmount;

        bool becameHighest = _isEligible(auction, bidAmount) && _beatsHighest(auction, msg.sender, bidAmount);
        if (becameHighest) {
            auction.highestBid = bidAmount;
            auction.highestBidder = msg.sender;
        }
        emit BidRevealed(auctionId, msg.sender, bidAmount, becameHighest);
    }

    /// @notice Fixes the auction result and starts the payment window.
    /// @dev Anyone can call this once, after revealDeadline. It has no loop,
    /// because revealBid already keeps track of the highest bid.
    /// @param auctionId The auction to finalize.
    function finalize(uint256 auctionId) external {
        Auction storage auction = _getAuction(auctionId);
        if (block.timestamp <= auction.revealDeadline) revert RevealNotOver();
        if (auction.status != Status.Open) revert AlreadyFinalized();

        auction.finalizedAt = uint64(block.timestamp);
        auction.status = auction.highestBidder == address(0) ? Status.NoWinner : Status.AwaitingPayment;
        emit AuctionFinalized(auctionId, auction.highestBidder, auction.highestBid);
    }

    /// @notice Pays the rest of the winning bid and credits the seller.
    /// @dev Winner only, within the payment window. The ETH sent must equal
    /// winningBid - deposit. The seller is credited the full winning bid.
    /// @param auctionId The auction that the caller won.
    function payWinningBid(uint256 auctionId) external payable {
        Auction storage auction = _getAuction(auctionId);
        _requireAwaitingPayment(auction);
        if (msg.sender != auction.highestBidder) revert NotWinner();
        if (block.timestamp > _paymentDeadline(auction)) revert PaymentWindowOver();

        uint256 expected = auction.highestBid - auction.deposit;
        if (msg.value != expected) revert IncorrectPayment(expected, msg.value);

        auction.status = Status.Paid;
        proceeds[auction.seller] += auction.highestBid;
        emit WinnerPaid(auctionId, msg.sender, msg.value);
    }

    /// @notice Gives an unpaying winner's deposit to the seller.
    /// @dev Anyone can call this after the payment window has closed.
    /// @param auctionId The auction whose winner did not pay.
    function declareDefault(uint256 auctionId) external {
        Auction storage auction = _getAuction(auctionId);
        _requireAwaitingPayment(auction);
        if (block.timestamp <= _paymentDeadline(auction)) revert PaymentWindowOpen();

        auction.status = Status.Defaulted;
        proceeds[auction.seller] += auction.deposit;
        emit WinnerDefaulted(auctionId, auction.highestBidder, auction.deposit);
    }

    /// @notice Returns the deposit of a valid revealer who did not win.
    /// @dev Allowed after finalize. The caller must have revealed, must not be
    /// the winner and must not have been refunded. State changes before ETH is sent.
    /// @param auctionId The auction to get a refund from.
    function withdrawRefund(uint256 auctionId) external nonReentrant {
        Auction storage auction = _getAuction(auctionId);
        if (auction.status == Status.Open) revert NotFinalized();

        Bid storage bid = bids[auctionId][msg.sender];
        if (!bid.revealed) revert NotRevealed();
        if (msg.sender == auction.highestBidder) revert WinnerCannotRefund();
        if (bid.refunded) revert AlreadyRefunded();

        bid.refunded = true;
        emit RefundWithdrawn(auctionId, msg.sender, auction.deposit);
        _sendEth(msg.sender, auction.deposit);
    }

    /// @notice Credits the seller with deposits of bidders who never revealed.
    /// @dev Seller only, after revealDeadline, with at most MAX_FORFEIT_BATCH
    /// addresses. Skips addresses that never committed, revealed or were claimed.
    /// @param auctionId The auction to claim from.
    /// @param bidders The addresses to check.
    function claimForfeits(uint256 auctionId, address[] calldata bidders) external {
        Auction storage auction = _getAuction(auctionId);
        if (msg.sender != auction.seller) revert NotSeller();
        if (block.timestamp <= auction.revealDeadline) revert RevealNotOver();
        if (bidders.length > MAX_FORFEIT_BATCH) revert TooManyBidders();

        uint256 deposit = auction.deposit;
        uint256 total = 0;
        for (uint256 i = 0; i < bidders.length; i++) {
            Bid storage bid = bids[auctionId][bidders[i]];
            if (bid.commitment == bytes32(0) || bid.revealed || bid.forfeited) continue;

            bid.forfeited = true;
            total += deposit;
            emit ForfeitClaimed(auctionId, bidders[i], deposit);
        }
        proceeds[msg.sender] += total;
    }

    /// @notice Sends the caller all ETH credited to them as a seller.
    /// @dev Allowed at any time. The balance is cleared before ETH is sent.
    function withdrawProceeds() external nonReentrant {
        uint256 amount = proceeds[msg.sender];
        if (amount == 0) revert NothingToWithdraw();

        proceeds[msg.sender] = 0;
        emit ProceedsWithdrawn(msg.sender, amount);
        _sendEth(msg.sender, amount);
    }

    /// @notice Computes the commitment for a bid in this contract and auction.
    /// @dev Uses abi.encode so different inputs cannot share an encoding. Binding
    /// the chain, contract, auction and bidder stops copying and replaying.
    /// @param auctionId The auction the bid belongs to.
    /// @param bidder The address that will reveal the bid.
    /// @param bidAmount The bid in wei.
    /// @param salt A secret random 32-byte value.
    /// @return The SHA-256 commitment.
    function computeCommitment(uint256 auctionId, address bidder, uint256 bidAmount, bytes32 salt)
        public
        view
        returns (bytes32)
    {
        return sha256(abi.encode(block.chainid, address(this), auctionId, bidder, bidAmount, salt));
    }

    /// @notice Returns all stored details of an auction.
    /// @dev Reverts if the auction does not exist.
    /// @param auctionId The auction to read.
    /// @return The auction details.
    function getAuction(uint256 auctionId) external view returns (Auction memory) {
        return _getAuction(auctionId);
    }

    /// @notice Returns the current phase of an auction.
    /// @dev The time-based phases need no transaction to advance.
    /// @param auctionId The auction to read.
    /// @return The current phase.
    function getPhase(uint256 auctionId) external view returns (Phase) {
        Auction storage auction = _getAuction(auctionId);
        Status status = auction.status;

        if (status == Status.Open) {
            if (block.timestamp <= auction.commitDeadline) return Phase.Commit;
            if (block.timestamp <= auction.revealDeadline) return Phase.Reveal;
            return Phase.AwaitingFinalize;
        }
        if (status == Status.NoWinner) return Phase.NoWinner;
        if (status == Status.Paid) return Phase.Paid;
        if (status == Status.Defaulted) return Phase.Defaulted;
        return block.timestamp <= _paymentDeadline(auction) ? Phase.AwaitingPayment : Phase.PaymentOverdue;
    }

    /// @notice Returns one bidder's stored status in an auction.
    /// @dev The amount stays zero until the bidder reveals.
    /// @param auctionId The auction to read.
    /// @param bidder The bidder to read.
    /// @return The bidder's commitment, revealed amount and flags.
    function getBidderStatus(uint256 auctionId, address bidder) external view returns (Bid memory) {
        _getAuction(auctionId);
        return bids[auctionId][bidder];
    }

    /// @notice Returns the current highest eligible revealed bid.
    /// @dev Both values stay zero until an eligible bid has been revealed.
    /// @param auctionId The auction to read.
    /// @return bidder The current highest bidder.
    /// @return amount The current highest bid.
    function getHighestBid(uint256 auctionId) external view returns (address bidder, uint256 amount) {
        Auction storage auction = _getAuction(auctionId);
        return (auction.highestBidder, auction.highestBid);
    }

    /// @notice Returns the last timestamp at which the winner can pay.
    /// @dev Returns zero until the auction has been finalized.
    /// @param auctionId The auction to read.
    /// @return The payment deadline.
    function getPaymentDeadline(uint256 auctionId) external view returns (uint256) {
        Auction storage auction = _getAuction(auctionId);
        return auction.status == Status.Open ? 0 : _paymentDeadline(auction);
    }

    /// @dev Loads an auction and reverts if it does not exist.
    function _getAuction(uint256 auctionId) private view returns (Auction storage auction) {
        auction = auctions[auctionId];
        if (auction.seller == address(0)) revert AuctionNotFound();
    }

    /// @dev Reverts unless the auction is waiting for its winner to pay.
    function _requireAwaitingPayment(Auction storage auction) private view {
        if (auction.status == Status.Open) revert NotFinalized();
        if (auction.status != Status.AwaitingPayment) revert NoPaymentDue();
    }

    /// @dev The sum is done in uint256, so two uint64 values cannot overflow.
    function _paymentDeadline(Auction storage auction) private view returns (uint256) {
        return uint256(auction.finalizedAt) + uint256(auction.paymentWindow);
    }

    /// @dev A bid must cover both the reserve and the deposit to be able to win.
    /// This also keeps winningBid - deposit from underflowing.
    function _isEligible(Auction storage auction, uint256 bidAmount) private view returns (bool) {
        return bidAmount >= auction.reservePrice && bidAmount >= auction.deposit;
    }

    /// @dev A higher bid wins. In a tie the lower address wins, so the result
    /// does not depend on the order of reveal transactions.
    function _beatsHighest(Auction storage auction, address bidder, uint256 bidAmount) private view returns (bool) {
        if (bidAmount != auction.highestBid) return bidAmount > auction.highestBid;
        return bidder < auction.highestBidder;
    }

    /// @dev Sends ETH and reverts if the recipient rejects it.
    function _sendEth(address recipient, uint256 amount) private {
        (bool success, ) = recipient.call{value: amount}("");
        if (!success) revert TransferFailed();
    }
}
