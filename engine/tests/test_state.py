from sealbid_engine.state import State, TxView


def test_versions_start_at_zero_and_rise_on_each_write():
    state = State()
    assert state.get(("a",)) == (None, 0)
    state.apply({("a",): 5})
    state.apply({("a",): 6})
    assert state.get(("a",)) == (6, 2)


def test_view_records_read_versions_and_buffers_writes():
    state = State()
    state.apply({("a",): 1})
    view = TxView(state)
    assert view.read(("a",)) == 1
    view.write(("b",), 2)
    assert view.read(("b",)) == 2
    assert view.reads == {("a",): 1}
    assert state.get(("b",)) == (None, 0)


def test_validation_fails_after_another_write():
    state = State()
    view = TxView(state)
    view.read(("a",))
    assert state.unchanged_since(view.reads)
    state.apply({("a",): 1})
    assert not state.unchanged_since(view.reads)


def test_state_hash_depends_on_values_not_write_history():
    first, second = State(), State()
    first.apply({("a",): 1, ("b",): 2})
    second.apply({("b",): 0})
    second.apply({("b",): 2, ("a",): 1})
    assert first.state_hash() == second.state_hash()
    second.apply({("a",): 3})
    assert first.state_hash() != second.state_hash()
