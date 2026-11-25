"""Optimistic concurrent executor (OCC).

Worker threads take transactions from a queue and run them optimistically
through their own TxView. To commit, a worker takes the single global commit
lock and checks that every key it read still has the version it saw. If any
version changed, another transaction got there first: the worker counts an
abort and runs the transaction again. Otherwise it applies its writes, which
bumps those keys' versions, and records its place in the commit order.

Phases run one after another. Transactions inside a phase run in parallel.
"""

import queue
import threading
import time

from .serial import Run, execute
from .state import TxView


def run_occ(block, threads, work_rounds=0):
    state = block.genesis.copy()
    results = {}
    order = []
    aborts = [0]

    def worker(tasks):
        while True:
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
    elapsed = time.perf_counter() - start

    return Run(state, results, order, elapsed, aborts[0])
