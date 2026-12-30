"""Cumulative wall-clock budget for synchronous publisher acquisition."""

import signal
import threading
import time
from contextlib import contextmanager

import httpx

_waited = 0.0
_waiting = False


@contextmanager
def waiting_on_a_site():
    """Count the time an outside site takes, so a night that runs out of time can say where it went."""
    global _waited, _waiting
    if _waiting:
        yield
        return
    _waiting, started = True, time.monotonic()
    try:
        yield
    finally:
        _waiting = False
        _waited += time.monotonic() - started


def seconds_waited():
    """Seconds this process has spent waiting on outside sites."""
    return _waited


def seconds_left():
    """Seconds before the command stops this source, or None when nothing will."""
    if not hasattr(signal, "getitimer"):
        return None
    return signal.getitimer(signal.ITIMER_REAL)[0] or None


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
        with waiting_on_a_site():
            yield
    finally:
        if owns_timer:
            signal.setitimer(signal.ITIMER_REAL, 0)
            signal.signal(signal.SIGALRM, previous_handler)
            if previous_delay:
                signal.setitimer(signal.ITIMER_REAL,
                    max(0.000001, previous_delay - (time.monotonic() - started)), previous_interval)
