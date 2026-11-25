"""Generates a seeded block of auction transactions.

Every auction is created before the block starts. Inside the block each bidder
takes part in three transactions (commit, reveal, then pay or refund) and each
auction has one finalize, so an auction with k bidders adds 3k + 1
transactions.

The conflict percentage is the share of transactions aimed at one shared
"hot" auction. The other transactions go to separate small auctions.
Transactions run in four phases, one after another: commits, reveals,
finalizes, then payments and refunds.
"""

import random
from dataclasses import dataclass, field

from . import contract
from .state import State, TxView

START_TIME = 1_000_000
COMMIT_DEADLINE = START_TIME + 1_000
REVEAL_DEADLINE = COMMIT_DEADLINE + 1_000
PAYMENT_WINDOW = 1_000
DEPOSIT = 10**17  # 0.1 ETH in wei

PHASES = ["commit", "reveal", "finalize", "settle"]
PHASE_TIME = {
    "commit": COMMIT_DEADLINE - 1,
    "reveal": COMMIT_DEADLINE + 1,
    "finalize": REVEAL_DEADLINE + 1,
    "settle": REVEAL_DEADLINE + 2,
}


@dataclass(frozen=True)
class Transaction:
    index: int
    phase: str
    function: str
    sender: str
    value: int
    timestamp: int
    args: tuple
    auction_id: int


@dataclass
class Block:
    genesis: State
    phases: list  # one list of transactions per phase, in order
    info: dict = field(default_factory=dict)

    def transactions(self):
        return [tx for phase in self.phases for tx in phase]


def _address(rng):
    return "0x" + format(rng.getrandbits(160), "040x")


def _plan_auctions(n_tx, conflict, bidders_per_auction):
    """Return the number of bidders in each auction. The first is the hot one."""
    hot_target = round(n_tx * conflict)
    hot_bidders = max(1, (hot_target - 1) // 3)
    plan = [hot_bidders]
    remaining = n_tx - (3 * hot_bidders + 1)
    while remaining >= 4:
        bidders = min(bidders_per_auction, (remaining - 1) // 3)
        plan.append(bidders)
        remaining -= 3 * bidders + 1
    return plan


def generate_block(n_tx, conflict, bidders_per_auction=4, invalid_reveal_share=0.1, seed=0):
    rng = random.Random(seed)
    plan = _plan_auctions(n_tx, conflict, bidders_per_auction)
    genesis = State()
    phases = {name: [] for name in PHASES}

    for bidder_count in plan:
        seller = _address(rng)
        view = TxView(genesis)
        auction_id = contract.create_auction(
            view,
            contract.Context(seller, 0, START_TIME),
            COMMIT_DEADLINE,
            REVEAL_DEADLINE,
            DEPOSIT,
            DEPOSIT,
            PAYMENT_WINDOW,
            "Generated auction",
        )
        genesis.apply(view.writes)

        bids = []
        for _ in range(bidder_count):
            bidder = _address(rng)
            amount = DEPOSIT * rng.randint(1, 10) + rng.randrange(10**15)
            salt = rng.getrandbits(256).to_bytes(32, "big")
            valid = rng.random() >= invalid_reveal_share
            bids.append((bidder, amount, salt, valid))

        # The winner follows the contract's rule, so the block includes the
        # payment the winner would really send.
        valid_bids = [(amount, bidder) for bidder, amount, _, valid in bids if valid]
        winner = None
        if valid_bids:
            top = max(amount for amount, _ in valid_bids)
            winner = min((bidder for amount, bidder in valid_bids if amount == top), key=lambda a: int(a, 16))

        for bidder, amount, salt, valid in bids:
            commitment = contract.compute_commitment(auction_id, bidder, amount, salt)
            phases["commit"].append(("commit_bid", bidder, DEPOSIT, (auction_id, commitment), auction_id))
            reveal_salt = salt if valid else bytes(32)
            phases["reveal"].append(("reveal_bid", bidder, 0, (auction_id, amount, reveal_salt), auction_id))
            if bidder == winner:
                phases["settle"].append(("pay_winning_bid", bidder, amount - DEPOSIT, (auction_id,), auction_id))
            else:
                phases["settle"].append(("withdraw_refund", bidder, 0, (auction_id,), auction_id))
        phases["finalize"].append(("finalize", seller, 0, (auction_id,), auction_id))

    ordered = []
    index = 0
    for name in PHASES:
        entries = phases[name]
        rng.shuffle(entries)
        phase_txs = []
        for function, sender, value, args, auction_id in entries:
            phase_txs.append(Transaction(index, name, function, sender, value, PHASE_TIME[name], args, auction_id))
            index += 1
        ordered.append(phase_txs)

    total = index
    hot = sum(1 for phase in ordered for tx in phase if tx.auction_id == 1)
    info = {
        "n_tx": total,
        "hot_tx": hot,
        "conflict_actual": hot / total,
        "auctions": len(plan),
        "seed": seed,
    }
    return Block(genesis, ordered, info)
