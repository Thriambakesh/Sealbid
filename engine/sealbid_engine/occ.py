"""Optimistic concurrent executor (OCC).

Worker threads take transactions from a queue and run them optimistically
through their own TxView. To commit, a worker takes the single global commit
lock and checks that every key it read still has the version it saw. If any
version changed, another transaction got there first: the worker counts an
abort and runs the transaction again. Otherwise it applies its writes, which
bumps those keys' versions, and records its place in the commit order.

Phases run one after another. Transactions inside a phase run in parallel.

An exception in a worker thread does not reach the main thread by itself, so
each worker records any error it hits, and run_occ raises it after the phase.
"""

import queue
import threading
import time

from .serial import Run, execute
from .state import TxView


def check_complete(block, run):
    """Raise unless every transaction in the block committed exactly once and
    has a result. A serial replay of run.order cannot catch a missing
    transaction, because it would leave out the same one."""
    expected = sorted(tx.index for tx in block.transactions())
    if sorted(run.order) != expected:
        raise RuntimeError("OCC run did not commit every transaction exactly once")
    if sorted(run.results) != expected:
        raise RuntimeError("OCC run is missing transaction results")


def run_occ(block, threads, work_rounds=0):
    state = block.genesis.copy()
    results = {}
    order = []
    aborts = [0]
    errors = []

    def run_tasks(tasks):
        while not errors:
            try:
                tx = tasks.get_nowait()
            except queue.Empty:
                return
            while True:
                view = TxView(state)
                try:
                    result = execute(view, tx, work_rounds)
                except Exception:
                    # Values read from a mix of old and new state can break
                    # code that would work on a consistent state. If a read is
                    # out of date, that was the cause: retry. Otherwise it is a
                    # real bug.
                    with state.commit_lock:
                        if state.unchanged_since(view.reads):
                            raise
                        aborts[0] += 1
                    continue
                with state.commit_lock:
                    if state.unchanged_since(view.reads):
                        state.apply(view.writes)
                        order.append(tx.index)
                        results[tx.index] = result
                        break
                    aborts[0] += 1

    def worker(tasks):
        try:
            run_tasks(tasks)
        except BaseException as error:  # handed to the main thread below
            errors.append(error)

    start = time.perf_counter()
    for phase in block.phases:
        tasks = queue.SimpleQueue()
        for tx in phase:
            tasks.put(tx)
        workers = [threading.Thread(target=worker, args=(tasks,)) for _ in range(threads)]
        for thread in workers:
            thread.start()
        for thread in workers:
            thread.join()
        if errors:
            raise errors[0]
    elapsed = time.perf_counter() - start

    run = Run(state, results, order, elapsed, aborts[0])
    check_complete(block, run)
    return run
