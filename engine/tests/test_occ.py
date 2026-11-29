"""The OCC executor must be equivalent to running the block serially in the
order its transactions committed."""

import pytest

from sealbid_engine.occ import run_occ
from sealbid_engine.serial import run_serial
from sealbid_engine.workload import generate_block

SEEDS = range(12)
THREADS = [1, 2, 4, 8, 16]


@pytest.mark.parametrize("threads", THREADS)
def test_occ_matches_serial_execution_in_commit_order(threads):
    total_aborts = 0
    for seed in SEEDS:
        conflict = [0.1, 0.25, 0.5, 0.9][seed % 4]
        block = generate_block(80, conflict, seed=seed)
        # A little work per transaction makes threads overlap, so conflicts happen.
        concurrent = run_occ(block, threads, work_rounds=2)
        replay = run_serial(block, order=concurrent.order)

        assert sorted(concurrent.order) == list(range(block.info["n_tx"]))
        assert concurrent.state.state_hash() == replay.state.state_hash()
        assert concurrent.results == replay.results
        total_aborts += concurrent.aborts

    if threads == 1:
        assert total_aborts == 0


def test_the_correctness_check_really_sees_conflicts():
    aborts = sum(run_occ(generate_block(120, 0.9, seed=seed), 8, work_rounds=2).aborts for seed in SEEDS)
    assert aborts > 0


def test_occ_reaches_the_same_final_state_as_the_original_order():
    # Within a phase, the auction rules do not depend on order (ties go to
    # the lower address), so the final state also matches block order.
    for seed in range(4):
        block = generate_block(100, 0.5, seed=seed)
        assert run_occ(block, 8, work_rounds=2).state.state_hash() == run_serial(block).state.state_hash()


def test_some_transactions_revert_as_the_workload_intends():
    block = generate_block(200, 0.25, invalid_reveal_share=0.2, seed=5)
    errors = {result.error for result in run_serial(block).results.values() if not result.ok}
    assert errors == {"InvalidReveal", "NotRevealed"}


def test_an_error_in_a_worker_thread_reaches_the_caller(monkeypatch):
    # A genuine bug (raised while the transaction's reads are current) must
    # not be swallowed by the worker thread.
    import sealbid_engine.occ as occ

    def broken(view, tx, work_rounds):
        raise ValueError("bug in contract logic")

    monkeypatch.setattr(occ, "execute", broken)
    with pytest.raises(ValueError, match="bug in contract logic"):
        run_occ(generate_block(40, 0.25, seed=0), 4)


def test_an_incomplete_run_is_rejected():
    from sealbid_engine.occ import check_complete

    block = generate_block(40, 0.25, seed=0)
    run = run_occ(block, 4)
    check_complete(block, run)  # a real run passes

    missing = run.order[-1]
    run.order.remove(missing)
    del run.results[missing]
    # The serial replay of the shortened order would still match the run...
    replay = run_serial(block, order=run.order)
    assert replay.results == run.results
    # ...so only the completeness check catches it.
    with pytest.raises(RuntimeError, match="exactly once"):
        check_complete(block, run)
