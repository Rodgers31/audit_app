"""Checks that run after every nightly, one file each.

``check_<name>.py`` in this folder holds ``NAME``, one plain sentence saying
what should be true, and ``run(session) -> list[str]``: an empty list passes,
each string is one problem in plain words. The runner finds files by name, so
adding a check never means editing this file or the workflow.

A check that can't be loaded, crashes, or answers with something else counts as
a problem. The others still run. Each check gets the same read-only view of the
database and nothing it does there is kept.
"""
from __future__ import annotations

import importlib
import json
import logging
import os
import time
from dataclasses import dataclass, field
from pathlib import Path

logger = logging.getLogger("seeding.nightly_checks")

FOLDER = Path(__file__).parent


@dataclass
class Outcome:
    check: str
    name: str
    problems: list[str] = field(default_factory=list)
    seconds: float = 0.0


def find_checks(folder: Path = FOLDER) -> list[str]:
    return sorted(path.stem for path in folder.glob("check_*.py"))


def _run_one(check: str, session, load) -> Outcome:
    outcome = Outcome(check, check)
    started = time.monotonic()
    try:
        module = load(check)
        name, run = getattr(module, "NAME", None), getattr(module, "run", None)
        if isinstance(name, str) and name.strip():
            outcome.name = name.strip()
        else:
            outcome.problems.append(f"{check}.py has no NAME saying what it checks.")
        if not callable(run):
            outcome.problems.append(f"{check}.py has no run(session), so nothing was checked.")
        else:
            problems = run(session)
            if not isinstance(problems, list) or any(not isinstance(p, str) or not p.strip() for p in problems):
                outcome.problems.append(f"{check}.py didn't answer with a list of plain sentences.")
            else:
                outcome.problems.extend(problems)
    except Exception as exc:
        # The class, not the message: a database error can carry its address.
        logger.exception("Nightly check %s stopped", check)
        outcome.problems.append(f"The check stopped with {type(exc).__name__} before it finished.")
    finally:
        session.rollback()
    outcome.seconds = round(time.monotonic() - started, 1)
    return outcome


def _refuse_commit():
    raise RuntimeError("a nightly check only reads")


def run_checks(session_factory, *, folder: Path = FOLDER, load=None) -> list[Outcome]:
    load = load or (lambda check: importlib.import_module(f"{__name__}.{check}"))
    outcomes = []
    for check in find_checks(folder):
        session = session_factory()
        session.commit = _refuse_commit
        try:
            if session.get_bind().dialect.name == "postgresql":
                from sqlalchemy import text

                session.execute(text("SET TRANSACTION READ ONLY"))
                session.execute(text("SET LOCAL statement_timeout='30s'"))
            outcomes.append(_run_one(check, session, load))
        finally:
            session.close()
    return outcomes


def report(outcomes: list[Outcome]) -> str:
    lines = []
    for o in outcomes:
        lines.append(f"[{'FAIL' if o.problems else 'OK'}] {o.name} ({o.seconds}s)")
        lines.extend(f"    - {p}" for p in o.problems)
    problems = sum(len(o.problems) for o in outcomes)
    lines.append(f"{len(outcomes)} check(s), {problems} problem(s).")
    return "\n".join(lines)


def main() -> int:
    from database import SessionLocal

    outcomes = run_checks(SessionLocal)
    if not outcomes:
        print("[FAIL] No nightly check was found.")
        return 1
    print(report(outcomes))
    if path := os.environ.get("GITHUB_OUTPUT"):
        problems = [f"{o.name} {p}" for o in outcomes for p in o.problems]
        with open(path, "a", encoding="utf-8") as output:
            output.write(f"problems={json.dumps(problems)}\n")
    return 1 if any(o.problems for o in outcomes) else 0
