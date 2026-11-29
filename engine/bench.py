"""Runs experiments A, B and C and writes CSVs, plots and setup details.

Usage, from the engine folder:
    .venv\\Scripts\\python bench.py           full run, writes docs/results/engine
    .venv\\Scripts\\python bench.py --quick   short smoke run, writes a scratch folder

Every data point is averaged over several runs. Each run uses a new seed, so a
new block, and executes it both serially and with OCC. Every OCC run is also
checked against a serial replay of its commit order.
"""

import argparse
import csv
import json
import os
import platform
import statistics
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

from sealbid_engine.occ import check_complete, run_occ  # noqa: E402
from sealbid_engine.serial import run_serial  # noqa: E402
from sealbid_engine.work import calibrate  # noqa: E402
from sealbid_engine.workload import generate_block  # noqa: E402

ENGINE = Path(__file__).resolve().parent
DEFAULT_OUT = ENGINE.parent / "docs" / "results" / "engine"

FIELDS = [
    "experiment", "run", "seed", "n_tx", "conflict_target", "conflict_actual", "threads",
    "serial_seconds", "occ_seconds", "serial_tps", "occ_tps", "speedup", "aborts", "abort_rate",
]
SUMMARY_FIELDS = [
    "experiment", "n_tx", "threads", "conflict_target", "conflict_actual_mean", "runs",
    "serial_tps_mean", "serial_tps_std", "occ_tps_mean", "occ_tps_std",
    "speedup_mean", "speedup_std", "aborts_mean", "aborts_std", "abort_rate_mean",
]


def measure(experiment, n_tx, conflict, threads, rounds, runs, raw_rows):
    rows = []
    for run in range(runs):
        block = generate_block(n_tx, conflict, seed=run)
        serial = run_serial(block, rounds)
        concurrent = run_occ(block, threads, rounds)

        check_complete(block, concurrent)  # every transaction committed once, with a result
        replay = run_serial(block, order=concurrent.order)
        if replay.state.state_hash() != concurrent.state.state_hash() or replay.results != concurrent.results:
            raise RuntimeError(f"OCC result differs from its serial replay ({experiment}, run {run})")

        count = block.info["n_tx"]
        row = {
            "experiment": experiment,
            "run": run,
            "seed": run,
            "n_tx": count,
            "conflict_target": conflict,
            "conflict_actual": round(block.info["conflict_actual"], 4),
            "threads": threads,
            "serial_seconds": serial.elapsed,
            "occ_seconds": concurrent.elapsed,
            "serial_tps": count / serial.elapsed,
            "occ_tps": count / concurrent.elapsed,
            "speedup": serial.elapsed / concurrent.elapsed,
            "aborts": concurrent.aborts,
            "abort_rate": concurrent.aborts / count,
        }
        rows.append(row)
        raw_rows.append(row)

    def mean(name):
        return statistics.mean(row[name] for row in rows)

    def std(name):
        return statistics.stdev(row[name] for row in rows) if len(rows) > 1 else 0.0

    summary = {
        "experiment": experiment,
        "n_tx": rows[0]["n_tx"],
        "threads": threads,
        "conflict_target": conflict,
        "conflict_actual_mean": round(mean("conflict_actual"), 4),
        "runs": runs,
        "serial_tps_mean": mean("serial_tps"),
        "serial_tps_std": std("serial_tps"),
        "occ_tps_mean": mean("occ_tps"),
        "occ_tps_std": std("occ_tps"),
        "speedup_mean": mean("speedup"),
        "speedup_std": std("speedup"),
        "aborts_mean": mean("aborts"),
        "aborts_std": std("aborts"),
        "abort_rate_mean": mean("abort_rate"),
    }
    print(
        f"{experiment}: n={summary['n_tx']} threads={threads} conflict={conflict} "
        f"speedup={summary['speedup_mean']:.2f}±{summary['speedup_std']:.2f} aborts={summary['aborts_mean']:.1f}",
        flush=True,
    )
    return summary


def write_csv(path, fields, rows):
    with open(path, "w", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=fields)
        writer.writeheader()
        for row in rows:
            writer.writerow({key: (f"{value:.6g}" if isinstance(value, float) else value) for key, value in row.items()})


def machine_details():
    details = {
        "os": platform.platform(),
        "python": sys.version.split()[0],
        "logical_processors": os.cpu_count(),
        "cpu": platform.processor(),
        "physical_cores": "unknown",
    }
    if sys.platform == "win32":
        try:
            import winreg

            key = winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"HARDWARE\DESCRIPTION\System\CentralProcessor\0")
            details["cpu"] = winreg.QueryValueEx(key, "ProcessorNameString")[0].strip()
            cores = subprocess.run(
                ["powershell", "-NoProfile", "-Command", "(Get-CimInstance Win32_Processor).NumberOfCores"],
                capture_output=True, text=True, timeout=30,
            )
            details["physical_cores"] = int(cores.stdout.strip())
        except Exception:
            pass
    return details


def plot_throughput(rows, path):
    figure, axis = plt.subplots(figsize=(7, 4.5))
    sizes = [row["n_tx"] for row in rows]
    axis.errorbar(sizes, [row["serial_tps_mean"] for row in rows], yerr=[row["serial_tps_std"] for row in rows],
                  marker="o", capsize=3, label="Serial")
    axis.errorbar(sizes, [row["occ_tps_mean"] for row in rows], yerr=[row["occ_tps_std"] for row in rows],
                  marker="s", capsize=3, label=f"OCC ({rows[0]['threads']} threads)")
    axis.set_xlabel("Transactions per block")
    axis.set_ylabel("Throughput (transactions per second)")
    axis.set_title("Experiment A: throughput at 25% conflict")
    axis.grid(alpha=0.3)
    axis.legend()
    figure.tight_layout()
    figure.savefig(path, dpi=150)
    plt.close(figure)


def plot_threads(rows, path):
    figure, (left, right) = plt.subplots(1, 2, figsize=(10, 4.2))
    threads = [row["threads"] for row in rows]
    left.errorbar(threads, [row["speedup_mean"] for row in rows], yerr=[row["speedup_std"] for row in rows],
                  marker="o", capsize=3)
    left.axhline(1, color="grey", linewidth=1, linestyle=":")
    left.set_xlabel("Threads")
    left.set_ylabel("Speedup over serial")
    left.set_xscale("log", base=2)
    left.set_xticks(threads, [str(t) for t in threads])
    left.grid(alpha=0.3)
    right.errorbar(threads, [row["aborts_mean"] for row in rows], yerr=[row["aborts_std"] for row in rows],
                   marker="s", capsize=3, color="tab:red")
    right.set_xlabel("Threads")
    right.set_ylabel("Aborts per block")
    right.set_xscale("log", base=2)
    right.set_xticks(threads, [str(t) for t in threads])
    right.grid(alpha=0.3)
    figure.suptitle(f"Experiment B: {rows[0]['n_tx']} transactions at 25% conflict")
    figure.tight_layout()
    figure.savefig(path, dpi=150)
    plt.close(figure)


def amdahl_estimate(conflict, threads):
    # Treat hot-auction transactions as serial and the rest as parallel.
    return 1 / (conflict + (1 - conflict) / threads)


def plot_conflict(rows, path):
    figure, axis = plt.subplots(figsize=(7, 4.5))
    conflicts = [row["conflict_actual_mean"] * 100 for row in rows]
    threads = rows[0]["threads"]
    axis.errorbar(conflicts, [row["speedup_mean"] for row in rows], yerr=[row["speedup_std"] for row in rows],
                  marker="o", capsize=3, label=f"OCC measured ({threads} threads)")
    axis.plot(conflicts, [amdahl_estimate(row["conflict_actual_mean"], threads) for row in rows],
              linestyle="--", marker="x", label="Amdahl estimate")
    axis.axhline(1, color="grey", linewidth=1, linestyle=":")
    axis.set_xlabel("Transactions aimed at the hot auction (%)")
    axis.set_ylabel("Speedup over serial")
    axis.set_title(f"Experiment C: {rows[0]['n_tx']} transactions")
    axis.grid(alpha=0.3)
    axis.legend()
    figure.tight_layout()
    figure.savefig(path, dpi=150)
    plt.close(figure)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--quick", action="store_true", help="short smoke run")
    parser.add_argument("--out", type=Path, default=None)
    args = parser.parse_args()

    runs = 2 if args.quick else 10
    out = args.out or (ENGINE / ".bench-quick" if args.quick else DEFAULT_OUT)
    out.mkdir(parents=True, exist_ok=True)

    rounds, per_hash = calibrate()
    print(f"Simulated work: {rounds} hashes per transaction ({per_hash * 1000:.4f} ms per hash)", flush=True)
    raw = []

    # Pilot: choose 8 or 16 threads for experiments A and C.
    pilot = [measure("pilot", 300, 0.25, threads, rounds, 3, raw) for threads in (8, 16)]
    chosen = max(pilot, key=lambda row: row["speedup_mean"])["threads"]
    print(f"Chosen thread count: {chosen}", flush=True)

    sizes = [50, 100] if args.quick else [50, 100, 300, 400, 500]
    experiment_a = [measure("A", n, 0.25, chosen, rounds, runs, raw) for n in sizes]
    experiment_b = [measure("B", 100, 0.25, t, rounds, runs, raw) for t in (1, 2, 4, 8, 16)]
    experiment_c = [measure("C", 100, c, chosen, rounds, runs, raw) for c in (0.1, 0.25, 0.5, 0.9)]

    for row in experiment_c:
        row["amdahl_estimate"] = amdahl_estimate(row["conflict_actual_mean"], chosen)

    write_csv(out / "pilot.csv", SUMMARY_FIELDS, pilot)
    write_csv(out / "experiment_a.csv", SUMMARY_FIELDS, experiment_a)
    write_csv(out / "experiment_b.csv", SUMMARY_FIELDS, experiment_b)
    write_csv(out / "experiment_c.csv", SUMMARY_FIELDS + ["amdahl_estimate"], experiment_c)
    write_csv(out / "runs.csv", FIELDS, raw)

    plot_throughput(experiment_a, out / "throughput_vs_transactions.png")
    plot_threads(experiment_b, out / "speedup_aborts_vs_threads.png")
    plot_conflict(experiment_c, out / "speedup_vs_conflict.png")

    setup = {
        "command": "python bench.py" + (" --quick" if args.quick else ""),
        "finished_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "machine": machine_details(),
        "runs_per_point": runs,
        "pilot_runs": 3,
        "chosen_threads": chosen,
        "hashes_per_transaction": rounds,
        "reveal_work_factor": 1.5,
        "milliseconds_per_hash": round(per_hash * 1000, 5),
        "work_per_transaction_ms_target": 1.0,
        "workload": "4 phases (commit, reveal, finalize, settle); hot auction = auction 1; "
                    "4 bidders per other auction; 10% invalid reveals",
    }
    (out / "setup.json").write_text(json.dumps(setup, indent=2) + "\n")
    print(f"Wrote results to {out}", flush=True)


if __name__ == "__main__":
    main()
