"""Sequential executor: runs the block one transaction at a time. This is the
baseline, and it is how Ethereum clients execute blocks today."""

import time
from dataclasses import dataclass

from . import contract
from .state import TxView
from .work import rounds_for, simulated_work


@dataclass(frozen=True)
class Result:
    ok: bool
    error: str | None
    returned: object


@dataclass
class Run:
    state: object
    results: dict  # transaction index -> Result
    order: list  # transaction indexes in commit order
    elapsed: float
    aborts: int = 0


def execute(view, tx, work_rounds):
    """Run one transaction against a view. A revert leaves no writes behind.

    Half of the simulated work runs before the contract logic and half after
    it. Real execution reads storage throughout a transaction, so there is a
    gap between reading state and committing, in which another transaction
    can change what was read.
    """
    rounds = rounds_for(tx.function, work_rounds)
    simulated_work(rounds // 2)
    ctx = contract.Context(tx.sender, tx.value, tx.timestamp)
    try:
        returned = contract.FUNCTIONS[tx.function](view, ctx, *tx.args)
        result = Result(True, None, returned)
    except contract.Revert as revert:
        view.writes.clear()
        result = Result(False, revert.error, None)
    simulated_work(rounds - rounds // 2)
    return result


def run_serial(block, work_rounds=0, order=None):
    """Run every transaction in block order, or in the given order of indexes."""
    transactions = block.transactions()
    if order is not None:
        by_index = {tx.index: tx for tx in transactions}
        transactions = [by_index[index] for index in order]

    state = block.genesis.copy()
    results = {}
    start = time.perf_counter()
    for tx in transactions:
        view = TxView(state)
        results[tx.index] = execute(view, tx, work_rounds)
        state.apply(view.writes)
    elapsed = time.perf_counter() - start

    return Run(state, results, [tx.index for tx in transactions], elapsed)
