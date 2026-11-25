"""A Python copy of SealBidAuctionHouse.sol.

Each function takes a TxView, the caller's context and the function's
arguments. It checks the same rules in the same order as the contract and
raises Revert with the contract's custom error name when a rule fails.
"""

import hashlib
from dataclasses import dataclass

CHAIN_ID = 31337
CONTRACT_ADDRESS = "0x5fbdb2315678afecb367f032d93f642f64180aa3"
ZERO_ADDRESS = "0x" + "0" * 40
ZERO_HASH = bytes(32)
MAX_DESCRIPTION_BYTES = 256
MAX_FORFEIT_BATCH = 100

# Status values, in the same order as the contract's enum.
OPEN, NO_WINNER, AWAITING_PAYMENT, PAID, DEFAULTED = range(5)


class Revert(Exception):
    """A rule failed. The transaction changes nothing."""

    def __init__(self, error):
        super().__init__(error)
        self.error = error


@dataclass(frozen=True)
class Context:
    sender: str
    value: int
    timestamp: int


def auction_key(auction_id, field):
    return ("auction", auction_id, field)


def bid_key(auction_id, bidder, field):
    return ("bid", auction_id, bidder, field)


def proceeds_key(seller):
    return ("proceeds", seller)


def _word(number):
    return number.to_bytes(32, "big")


def _address_word(address):
    return bytes(12) + bytes.fromhex(address[2:])


def compute_commitment(auction_id, bidder, bid_amount, salt, chain_id=CHAIN_ID, contract=CONTRACT_ADDRESS):
    """sha256(abi.encode(chainid, contract, auctionId, bidder, bidAmount, salt))"""
    encoded = (
        _word(chain_id)
        + _address_word(contract)
        + _word(auction_id)
        + _address_word(bidder)
        + _word(bid_amount)
        + salt
    )
    return hashlib.sha256(encoded).digest()


def _seller(view, auction_id):
    seller = view.read(auction_key(auction_id, "seller"))
    if seller is None:
        raise Revert("AuctionNotFound")
    return seller


def _payment_deadline(view, auction_id):
    finalized_at = view.read(auction_key(auction_id, "finalized_at"), 0)
    return finalized_at + view.read(auction_key(auction_id, "payment_window"))


def _require_awaiting_payment(view, auction_id):
    status = view.read(auction_key(auction_id, "status"))
    if status == OPEN:
        raise Revert("NotFinalized")
    if status != AWAITING_PAYMENT:
        raise Revert("NoPaymentDue")


def create_auction(view, ctx, commit_deadline, reveal_deadline, deposit, reserve_price, payment_window, description):
    if ctx.timestamp >= commit_deadline or commit_deadline >= reveal_deadline:
        raise Revert("InvalidDeadlines")
    if deposit == 0:
        raise Revert("InvalidDeposit")
    if payment_window == 0:
        raise Revert("InvalidPaymentWindow")
    if len(description.encode()) > MAX_DESCRIPTION_BYTES:
        raise Revert("DescriptionTooLong")

    auction_id = view.read(("auction_count",), 0) + 1
    view.write(("auction_count",), auction_id)
    fields = {
        "seller": ctx.sender,
        "commit_deadline": commit_deadline,
        "reveal_deadline": reveal_deadline,
        "payment_window": payment_window,
        "deposit": deposit,
        "reserve_price": reserve_price,
        "description": description,
        "status": OPEN,
        "highest_bidder": ZERO_ADDRESS,
        "highest_bid": 0,
        "finalized_at": 0,
    }
    for field, value in fields.items():
        view.write(auction_key(auction_id, field), value)
    return auction_id


def commit_bid(view, ctx, auction_id, commitment):
    seller = _seller(view, auction_id)
    if ctx.timestamp > view.read(auction_key(auction_id, "commit_deadline")):
        raise Revert("CommitPhaseOver")
    if ctx.sender == seller:
        raise Revert("SellerCannotBid")
    if commitment == ZERO_HASH:
        raise Revert("InvalidCommitment")

    replaced = view.read(bid_key(auction_id, ctx.sender, "commitment")) is not None
    expected = 0 if replaced else view.read(auction_key(auction_id, "deposit"))
    if ctx.value != expected:
        raise Revert("IncorrectDeposit")

    view.write(bid_key(auction_id, ctx.sender, "commitment"), commitment)
    return replaced


def reveal_bid(view, ctx, auction_id, bid_amount, salt):
    _seller(view, auction_id)
    if ctx.timestamp <= view.read(auction_key(auction_id, "commit_deadline")):
        raise Revert("RevealNotStarted")
    if ctx.timestamp > view.read(auction_key(auction_id, "reveal_deadline")):
        raise Revert("RevealPhaseOver")

    commitment = view.read(bid_key(auction_id, ctx.sender, "commitment"))
    if commitment is None:
        raise Revert("NoCommitment")
    if view.read(bid_key(auction_id, ctx.sender, "revealed"), False):
        raise Revert("AlreadyRevealed")
    if compute_commitment(auction_id, ctx.sender, bid_amount, salt) != commitment:
        raise Revert("InvalidReveal")

    view.write(bid_key(auction_id, ctx.sender, "revealed"), True)
    view.write(bid_key(auction_id, ctx.sender, "amount"), bid_amount)

    # Like the contract's &&, the highest bid is only read for an eligible bid.
    eligible = bid_amount >= view.read(auction_key(auction_id, "reserve_price")) and bid_amount >= view.read(
        auction_key(auction_id, "deposit")
    )
    became_highest = False
    if eligible:
        highest = view.read(auction_key(auction_id, "highest_bid"))
        if bid_amount != highest:
            became_highest = bid_amount > highest
        else:
            highest_bidder = view.read(auction_key(auction_id, "highest_bidder"))
            became_highest = int(ctx.sender, 16) < int(highest_bidder, 16)
    if became_highest:
        view.write(auction_key(auction_id, "highest_bid"), bid_amount)
        view.write(auction_key(auction_id, "highest_bidder"), ctx.sender)
    return became_highest


def finalize(view, ctx, auction_id):
    _seller(view, auction_id)
    if ctx.timestamp <= view.read(auction_key(auction_id, "reveal_deadline")):
        raise Revert("RevealNotOver")
    if view.read(auction_key(auction_id, "status")) != OPEN:
        raise Revert("AlreadyFinalized")

    view.write(auction_key(auction_id, "finalized_at"), ctx.timestamp)
    winner = view.read(auction_key(auction_id, "highest_bidder"))
    view.write(auction_key(auction_id, "status"), NO_WINNER if winner == ZERO_ADDRESS else AWAITING_PAYMENT)
    return winner


def pay_winning_bid(view, ctx, auction_id):
    seller = _seller(view, auction_id)
    _require_awaiting_payment(view, auction_id)
    if ctx.sender != view.read(auction_key(auction_id, "highest_bidder")):
        raise Revert("NotWinner")
    if ctx.timestamp > _payment_deadline(view, auction_id):
        raise Revert("PaymentWindowOver")

    highest = view.read(auction_key(auction_id, "highest_bid"))
    if ctx.value != highest - view.read(auction_key(auction_id, "deposit")):
        raise Revert("IncorrectPayment")

    view.write(auction_key(auction_id, "status"), PAID)
    view.write(proceeds_key(seller), view.read(proceeds_key(seller), 0) + highest)
    return highest


def declare_default(view, ctx, auction_id):
    seller = _seller(view, auction_id)
    _require_awaiting_payment(view, auction_id)
    if ctx.timestamp <= _payment_deadline(view, auction_id):
        raise Revert("PaymentWindowOpen")

    deposit = view.read(auction_key(auction_id, "deposit"))
    view.write(auction_key(auction_id, "status"), DEFAULTED)
    view.write(proceeds_key(seller), view.read(proceeds_key(seller), 0) + deposit)
    return deposit


def withdraw_refund(view, ctx, auction_id):
    _seller(view, auction_id)
    if view.read(auction_key(auction_id, "status")) == OPEN:
        raise Revert("NotFinalized")
    if not view.read(bid_key(auction_id, ctx.sender, "revealed"), False):
        raise Revert("NotRevealed")
    if ctx.sender == view.read(auction_key(auction_id, "highest_bidder")):
        raise Revert("WinnerCannotRefund")
    if view.read(bid_key(auction_id, ctx.sender, "refunded"), False):
        raise Revert("AlreadyRefunded")

    view.write(bid_key(auction_id, ctx.sender, "refunded"), True)
    return view.read(auction_key(auction_id, "deposit"))


def claim_forfeits(view, ctx, auction_id, bidders):
    seller = _seller(view, auction_id)
    if ctx.sender != seller:
        raise Revert("NotSeller")
    if ctx.timestamp <= view.read(auction_key(auction_id, "reveal_deadline")):
        raise Revert("RevealNotOver")
    if len(bidders) > MAX_FORFEIT_BATCH:
        raise Revert("TooManyBidders")

    deposit = view.read(auction_key(auction_id, "deposit"))
    total = 0
    for bidder in bidders:
        if (
            view.read(bid_key(auction_id, bidder, "commitment")) is None
            or view.read(bid_key(auction_id, bidder, "revealed"), False)
            or view.read(bid_key(auction_id, bidder, "forfeited"), False)
        ):
            continue
        view.write(bid_key(auction_id, bidder, "forfeited"), True)
        total += deposit
    view.write(proceeds_key(seller), view.read(proceeds_key(seller), 0) + total)
    return total


def withdraw_proceeds(view, ctx):
    amount = view.read(proceeds_key(ctx.sender), 0)
    if amount == 0:
        raise Revert("NothingToWithdraw")
    view.write(proceeds_key(ctx.sender), 0)
    return amount


FUNCTIONS = {
    "create_auction": create_auction,
    "commit_bid": commit_bid,
    "reveal_bid": reveal_bid,
    "finalize": finalize,
    "pay_winning_bid": pay_winning_bid,
    "declare_default": declare_default,
    "withdraw_refund": withdraw_refund,
    "claim_forfeits": claim_forfeits,
    "withdraw_proceeds": withdraw_proceeds,
}
