from sealbid_engine.workload import PHASES, generate_block


def test_blocks_are_reproducible_from_the_seed():
    first = generate_block(100, 0.25, seed=3)
    second = generate_block(100, 0.25, seed=3)
    assert first.transactions() == second.transactions()
    assert first.genesis.state_hash() == second.genesis.state_hash()
    assert generate_block(100, 0.25, seed=4).transactions() != first.transactions()


def test_transaction_count_and_conflict_share_are_close_to_the_request():
    for n_tx in (50, 100, 300, 500):
        for conflict in (0.1, 0.25, 0.5, 0.9):
            block = generate_block(n_tx, conflict, seed=1)
            assert n_tx - 3 <= block.info["n_tx"] <= n_tx
            assert abs(block.info["conflict_actual"] - conflict) <= 0.05


def test_phases_run_in_order_with_indexes_in_block_order():
    block = generate_block(100, 0.25, seed=2)
    assert [phase[0].phase for phase in block.phases] == PHASES
    assert [tx.index for tx in block.transactions()] == list(range(block.info["n_tx"]))
