"""Build the verdict records under data/reference/audit_accounts/ from the PDFs.

The records are reference data that a person reviews in a pull request, like a
map or a table in a book. Nothing here runs on the server or at night. Run it
again when the Auditor-General publishes a new year:

    python scripts/build_audit_accounts.py national 2024/25 national.pdf --title "..."
    python scripts/build_audit_accounts.py county 2024/25 executives.pdf --title "..."

It stops with an error, and writes nothing, when a list has a gap, when the
body and the lists hold different numbers of accounts, or when the report was
not read to its last paragraph.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from seeding.extractors.oag_accounts import build_national_accounts, plain_name  # noqa: E402
from seeding.extractors.oag_blue_book import _represent_clipped_titles, read_pages  # noqa: E402
from seeding.extractors.oag_verdicts import (  # noqa: E402
    count_verdicts, parse_county_verdicts, parse_national_verdicts,
)

OUT = ROOT / "data" / "reference" / "audit_accounts"


def group_of() -> dict:
    groups = json.loads((OUT / "ministry_groups.json").read_text(encoding="utf-8"))["groups"]
    return {vote: group["slug"] for group in groups for vote in group["votes"]}


#: Printed wrong in the report itself: 2021/22 has "Kisiii".
MISPRINTED = {"kisiii": "kisii"}


def slug(name: str) -> str:
    words = name.lower().replace("’", "").replace("'", "").replace("/", " ").replace("-", " ")
    words = words.removesuffix(" city")
    key = "-".join(words.split())
    return MISPRINTED.get(key, key)


def report_of(sha256: str, title: str, pages) -> dict:
    return {"title": title, "sha256": sha256, "pages": len(pages)}


def national(year: str, pages, sha256: str, title: str) -> dict:
    """The newest report is split into accounts. An older one keeps its lists."""
    built = build_national_accounts(
        _represent_clipped_titles(pages, sha256), f"report-{year[:4]}-{int(year[:4]) + 1}.pdf",
        group_of(),
    )
    return {"year": year, "scope": "national", "report": report_of(sha256, title, pages), **built}


def national_lists(year: str, pages, sha256: str, title: str) -> dict:
    listed = parse_national_verdicts(pages)
    return {
        "year": year, "scope": "national", "report": report_of(sha256, title, pages),
        "counts": count_verdicts(listed),
        "list_pages": [min(r.pdf_page for r in listed), max(r.pdf_page for r in listed)],
        "accounts": [
            {"name": plain_name(r.name), "verdict": r.verdict, "list_page": r.pdf_page} for r in listed
        ],
    }


def county(year: str, pages, sha256: str, title: str) -> dict:
    listed = parse_county_verdicts(pages)
    return {
        "year": year, "basis": "list", "report": report_of(sha256, title, pages),
        "counts": count_verdicts(listed),
        "list_pages": [min(r.pdf_page for r in listed), max(r.pdf_page for r in listed)],
        "counties": {slug(r.name): {"verdict": r.verdict, "page": r.pdf_page} for r in listed},
    }


def write(name: str, data: dict) -> Path:
    path = OUT / name
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return path


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("kind", choices=("national", "national-lists", "county"))
    parser.add_argument("year", help='the auditor\'s label, such as "2024/25"')
    parser.add_argument("pdf", type=Path)
    parser.add_argument("--title", required=True, help="the report's title, as printed")
    args = parser.parse_args()
    with args.pdf.open("rb") as source:
        sha256 = hashlib.file_digest(source, "sha256").hexdigest()
    pages = read_pages(args.pdf, ocr_enabled=False, visible_only=args.kind == "county")
    if args.kind == "county":
        path = OUT / "county-executives.json"
        data = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {"years": []}
        data["years"] = [y for y in data["years"] if y["year"] != args.year]
        data["years"].append(county(args.year, pages, sha256, args.title))
        data["years"].sort(key=lambda y: y["year"], reverse=True)
        print(write(path.name, data))
        return
    build = national if args.kind == "national" else national_lists
    print(write(f"national-{args.year.replace('/', '-')}.json", build(args.year, pages, sha256, args.title)))


if __name__ == "__main__":
    main()
