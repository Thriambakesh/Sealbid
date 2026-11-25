"""Shows where OCC aborts come from, to explain experiment C.

Each phase is run on its own with OCC, so aborts can be counted per phase.
It also counts how many reveals in the hot auction become the new highest
bid, because only those reveals write the shared highest-bid keys.

Usage, from the engine folder:
    .venv\\Scripts\\python analyze_conflicts.py
"""

import csv
import statistics
from pathlib import Path

from sealbid_engine.occ import run_occ
from sealbid_engine.serial import run_serial
from sealbid_engine.work import calibrate
from sealbid_engine.workload import PHASES, Block, generate_block

OUT = Path(__file__).resolve().parent.parent / "docs" / "results" / "engine" / "conflict_analysis.csv"
THREADS = 8
N_TX = 100
RUNS = 10


def main():
    rounds, _ = calibrate()
    rows = []
    for conflict in (0.1, 0.25, 0.5, 0.9):
        aborts = {name: [] for name in PHASES}
        hot_reveals, new_leaders = [], []
        for seed in range(RUNS):
            block = generate_block(N_TX, conflict, seed=seed)
            state = block.genesis.copy()
            for phase in block.phases:
                result = run_occ(Block(state, [phase]), THREADS, rounds)
                aborts[phase[0].phase].append(result.aborts)
                state = result.state

            serial = run_serial(block)
            hot = [tx for tx in block.transactions() if tx.function == "reveal_bid" and tx.auction_id == 1]
            hot_reveals.append(len(hot))
            new_leaders.append(sum(1 for tx in hot if serial.results[tx.index].returned))

        row = {"conflict_target": conflict, "threads": THREADS, "n_tx": N_TX, "runs": RUNS}
        for name in PHASES:
            row[f"{name}_aborts_mean"] = round(statistics.mean(aborts[name]), 2)
        row["hot_reveals_mean"] = round(statistics.mean(hot_reveals), 2)
        row["hot_new_highest_mean"] = round(statistics.mean(new_leaders), 2)
        rows.append(row)
        print(row, flush=True)

    with open(OUT, "w", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    print(f"Wrote {OUT}")


if __name__ == "__main__":
    main()
