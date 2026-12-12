"""Cumulative wall-clock budget for synchronous publisher acquisition."""

import signal
import threading
import time
from contextlib import contextmanager

import httpx


@contextmanager
def _wall_clock_budget(seconds):
    """Interrupt DNS, rate-limit waits and body reads without extending CLI alarm.

    The seeder runs synchronously in a main-thread process. Unsupported direct
    callers refuse rather than silently offer a cooperative-only deadline.
    """
    if threading.current_thread() is not threading.main_thread() or not hasattr(signal, "setitimer"):
        raise ValueError("Bounded acquisition requires a main-thread interval timer")
    previous_handler = signal.getsignal(signal.SIGALRM)
    previous_delay, previous_interval = signal.getitimer(signal.ITIMER_REAL)
    started = time.monotonic()
    # An earlier domain alarm retains its stronger refusal contract.
    owns_timer = previous_delay == 0 or previous_delay > seconds
    def expired(signum, frame):
        raise httpx.TimeoutException("body acquisition wall-clock deadline exceeded")
    if owns_timer:
        signal.signal(signal.SIGALRM, expired)
        signal.setitimer(signal.ITIMER_REAL, seconds)
    try:
        yield
    finally:
        if owns_timer:
            signal.setitimer(signal.ITIMER_REAL, 0)
            signal.signal(signal.SIGALRM, previous_handler)
            if previous_delay:
                signal.setitimer(signal.ITIMER_REAL,
                    max(0.000001, previous_delay - (time.monotonic() - started)), previous_interval)
