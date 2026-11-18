"""Step 1 smoke tests: the Python environment is ready for the engine."""

import sys

import matplotlib

import sealbid_engine


def test_python_version_is_3_12():
    assert sys.version_info[:2] == (3, 12)


def test_engine_package_imports():
    assert sealbid_engine.__version__ == "0.1.0"


def test_matplotlib_is_available():
    assert matplotlib.__version__ == "3.11.2"
