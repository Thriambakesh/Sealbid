"""Simulated execution work.

Real contract execution takes time, so each transaction also hashes a 64 KB
buffer with SHA-256 a number of times. Python's hashlib releases the GIL for
inputs this large, so threads can hash in parallel.
"""

import hashlib
import time

BUFFER = bytes(64 * 1024)
REVEAL_FACTOR = 1.5  # Reveals do a bit more work, as in the contract.


def simulated_work(rounds):
    for _ in range(rounds):
        hashlib.sha256(BUFFER).digest()


def calibrate(target_seconds=0.001, samples=500):
    """Return how many hashes take about target_seconds on this machine."""
    simulated_work(50)  # warm up
    start = time.perf_counter()
    simulated_work(samples)
    per_hash = (time.perf_counter() - start) / samples
    return max(1, round(target_seconds / per_hash)), per_hash


def rounds_for(function_name, base_rounds):
    if function_name == "reveal_bid":
        return round(base_rounds * REVEAL_FACTOR)
    return base_rounds
