import pytest

from sealbid_engine import contract
from sealbid_engine.contract import Context, Revert, auction_key, bid_key, compute_commitment
from sealbid_engine.state import State, TxView

SELLER = "0x" + "1" * 40
ALICE = "0x" + "a" * 40
BOB = "0x" + "b" * 40
SALT = bytes([0xAB]) * 32
T1, T2 = 2_000, 3_000
DEPOSIT = 100


def call(state, function, sender, timestamp, *args, value=0):
    """Run one call and keep its writes only if it succeeds."""
    view = TxView(state)
    result = getattr(contract, function)(view, Context(sender, value, timestamp), *args)
    state.apply(view.writes)
    return result


def new_auction(reserve=0):
    state = State()
    call(state, "create_auction", SELLER, 1_000, T1, T2, DEPOSIT, reserve, 500, "Item")
    return state


def commit(state, bidder, amount, salt=SALT):
    call(state, "commit_bid", bidder, T1, 1, compute_commitment(1, bidder, amount, salt), value=DEPOSIT)


def test_commitment_matches_the_solidity_contract():
    # Values printed by SealBidAuctionHouse.computeCommitment on Hardhat's
    # simulated chain (chain 31337, first deployment address).
    bidder = "0x70997970c51812dc3a010c7d01b50e0d17dc79c8"
    assert compute_commitment(7, bidder, 1234567890123456789, bytes([0xAB]) * 32).hex() == (
        "e5a028fb9e8a39bee01bf2fd1041f4485f3ab981784cf792372b96bbf38eb270"
    )
    assert compute_commitment(1, bidder, 0, bytes(32)).hex() == (
        "481eddc82d56d97af8f7e818345e83ee3668b777698407575abb3505ece6a6ec"
    )


def test_first_commit_needs_the_exact_deposit_and_a_replacement_needs_none():
    state = new_auction()
    commitment = compute_commitment(1, ALICE, 500, SALT)
    with pytest.raises(Revert, match="IncorrectDeposit"):
        call(state, "commit_bid", ALICE, T1, 1, commitment, value=DEPOSIT - 1)
    call(state, "commit_bid", ALICE, T1, 1, commitment, value=DEPOSIT)
    with pytest.raises(Revert, match="IncorrectDeposit"):
        call(state, "commit_bid", ALICE, T1, 1, commitment, value=DEPOSIT)
    assert call(state, "commit_bid", ALICE, T1, 1, commitment, value=0) is True


def test_seller_cannot_bid_and_commits_close_after_t1():
    state = new_auction()
    with pytest.raises(Revert, match="SellerCannotBid"):
        commit(state, SELLER, 500)
    with pytest.raises(Revert, match="CommitPhaseOver"):
        call(state, "commit_bid", ALICE, T1 + 1, 1, compute_commitment(1, ALICE, 1, SALT), value=DEPOSIT)


def test_a_wrong_reveal_reverts_and_writes_nothing():
    state = new_auction()
    commit(state, ALICE, 500)
    before = state.state_hash()
    view = TxView(state)
    with pytest.raises(Revert, match="InvalidReveal"):
        contract.reveal_bid(view, Context(ALICE, 0, T1 + 1), 1, 501, SALT)
    assert view.reads  # the failed call still read state
    assert state.state_hash() == before


def test_reveal_boundaries_match_the_contract():
    state = new_auction()
    commit(state, ALICE, 500)
    with pytest.raises(Revert, match="RevealNotStarted"):
        call(state, "reveal_bid", ALICE, T1, 1, 500, SALT)
    with pytest.raises(Revert, match="RevealPhaseOver"):
        call(state, "reveal_bid", ALICE, T2 + 1, 1, 500, SALT)
    assert call(state, "reveal_bid", ALICE, T2, 1, 500, SALT) is True


def test_a_tie_goes_to_the_lower_address_in_either_order():
    for order in ([ALICE, BOB], [BOB, ALICE]):
        state = new_auction()
        for bidder in order:
            commit(state, bidder, 500)
        for bidder in order:
            call(state, "reveal_bid", bidder, T1 + 1, 1, 500, SALT)
        assert state.value(auction_key(1, "highest_bidder")) == ALICE


def test_a_bid_below_the_deposit_cannot_win_even_with_no_reserve():
    state = new_auction(reserve=0)
    commit(state, ALICE, DEPOSIT - 1)
    assert call(state, "reveal_bid", ALICE, T1 + 1, 1, DEPOSIT - 1, SALT) is False
    call(state, "finalize", BOB, T2 + 1, 1)
    assert state.value(auction_key(1, "status")) == contract.NO_WINNER
    assert call(state, "withdraw_refund", ALICE, T2 + 1, 1) == DEPOSIT


def test_full_auction_credits_the_seller_and_blocks_the_winners_refund():
    state = new_auction()
    commit(state, ALICE, 500)
    commit(state, BOB, 300)
    call(state, "reveal_bid", ALICE, T1 + 1, 1, 500, SALT)
    call(state, "reveal_bid", BOB, T1 + 1, 1, 300, SALT)
    with pytest.raises(Revert, match="RevealNotOver"):
        call(state, "finalize", BOB, T2, 1)
    call(state, "finalize", BOB, T2 + 1, 1)
    with pytest.raises(Revert, match="WinnerCannotRefund"):
        call(state, "withdraw_refund", ALICE, T2 + 1, 1)
    with pytest.raises(Revert, match="IncorrectPayment"):
        call(state, "pay_winning_bid", ALICE, T2 + 1, 1, value=500)
    call(state, "pay_winning_bid", ALICE, T2 + 1, 1, value=500 - DEPOSIT)
    assert call(state, "withdraw_refund", BOB, T2 + 1, 1) == DEPOSIT
    assert call(state, "withdraw_proceeds", SELLER, T2 + 1) == 500


def test_default_and_forfeit_claims_credit_the_seller():
    state = new_auction()
    commit(state, ALICE, 500)
    commit(state, BOB, 300)
    call(state, "reveal_bid", ALICE, T1 + 1, 1, 500, SALT)
    call(state, "finalize", BOB, T2 + 1, 1)
    with pytest.raises(Revert, match="PaymentWindowOpen"):
        call(state, "declare_default", BOB, T2 + 1 + 500, 1)
    call(state, "declare_default", BOB, T2 + 1 + 501, 1)
    assert call(state, "claim_forfeits", SELLER, T2 + 1, 1, [BOB, BOB, ALICE]) == DEPOSIT
    assert state.value(bid_key(1, BOB, "forfeited")) is True
    assert call(state, "withdraw_proceeds", SELLER, T2 + 1) == 2 * DEPOSIT
    with pytest.raises(Revert, match="TooManyBidders"):
        call(state, "claim_forfeits", SELLER, T2 + 1, 1, [BOB] * 101)
