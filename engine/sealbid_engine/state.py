"""A key-value store where every key also has a version number.

Keys mirror the contract's storage, for example ("auction", 1, "highest_bid")
or ("bid", 1, "0xabc...", "revealed"). Each value is stored together with its
version in one tuple, so a reader never sees a value from one write and a
version from another.
"""

import hashlib
import threading

MISSING = (None, 0)


class State:
    def __init__(self, data=None):
        # key -> (value, version). A key that was never written has version 0.
        self._data = dict(data or {})
        self.commit_lock = threading.Lock()

    def copy(self):
        return State(self._data)

    def get(self, key):
        """Return (value, version) for a key."""
        return self._data.get(key, MISSING)

    def value(self, key, default=None):
        value = self._data.get(key, MISSING)[0]
        return default if value is None else value

    def apply(self, writes):
        """Store each written value and increase that key's version by 1."""
        for key, value in writes.items():
            version = self._data.get(key, MISSING)[1]
            self._data[key] = (value, version + 1)

    def unchanged_since(self, reads):
        """True if every key read still has the version it had when read."""
        return all(self._data.get(key, MISSING)[1] == version for key, version in reads.items())

    def state_hash(self):
        """SHA-256 of the sorted values. Versions are left out, so two runs
        that reach the same values give the same hash."""
        items = sorted((repr(key), repr(value)) for key, (value, _) in self._data.items())
        return hashlib.sha256(repr(items).encode()).hexdigest()


class TxView:
    """One transaction's window onto the state.

    Reads record the version they saw. Writes are buffered here and only reach
    the state if the transaction commits. A transaction reads its own writes.
    """

    def __init__(self, state):
        self.state = state
        self.reads = {}
        self.writes = {}

    def read(self, key, default=None):
        if key in self.writes:
            return self.writes[key]
        value, version = self.state.get(key)
        self.reads.setdefault(key, version)
        return default if value is None else value

    def write(self, key, value):
        self.writes[key] = value
