"""Write the reports the owner put on the site into the files a release carries.

For whoever prepares a release, so its files hold what readers see now, and a
server that can't reach the database still shows it. It only reads the table.

    python -m scripts.reports_up_into_files            # say what would be written
    python -m scripts.reports_up_into_files --write

Readers see the same before and after: a report that is up in the table still
wins over the file, and a test holds the two to the same answers.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

from sqlalchemy import select, text

from seeding.cob_report_reader import ONLY_BEFORE_IT_GOES_UP
from services.budget_records import FOLDER
from services.report_rows import reports, row_of, served


def as_file(row: dict) -> tuple[str, str]:
    """Its name, and its text: what readers get of it, the owner's notes included."""
    record = {name: part for name, part in served(row).items() if name not in ONLY_BEFORE_IT_GOES_UP}
    return f"{record['key']}.json", json.dumps(record, ensure_ascii=False, indent=1, sort_keys=False) + "\n"


def write(session, folder: Path = FOLDER, *, really: bool) -> list[str]:
    """One line for each report that is up. Files of reports that aren't up are left as they are."""
    if session.get_bind().dialect.name == "postgresql":
        session.execute(text("SET TRANSACTION READ ONLY"))
    lines = []
    for found in session.execute(select(reports).where(reports.c.state == "up").order_by(
            reports.c.kind, reports.c.year, reports.c.part)):
        name, words = as_file(row_of(found))
        target = folder / name
        if target.exists() and target.read_text(encoding="utf-8") == words:
            lines.append(f"{name}: the same already")
            continue
        lines.append(f"{name}: {'another file now' if target.exists() else 'new'}")
        if really:
            target.write_text(words, encoding="utf-8")
    session.rollback()
    return lines


def main(argv: list[str]) -> int:
    if argv not in ([], ["--write"]):
        print(__doc__)
        return 2
    from database import SessionLocal

    with SessionLocal() as session:
        lines = write(session, really=bool(argv))
    print("\n".join(lines) or "No report is up, so the files stay as they are.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
