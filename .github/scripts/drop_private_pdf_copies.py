#!/usr/bin/env python3
"""Take copies read from private storage out of the PDF cache before it is saved.

The Actions cache can be read by other workflow runs in this public repository.
``backend/seeding/held_reports.py`` marks where each copy came from. Anything
marked with an origin this file doesn't know to be public is taken out, so a new
private origin can't leak by being forgotten here. Standard library only: it
runs before the save even when the seeding dependencies are broken.
"""
import json
import sys
from pathlib import Path

#: Bytes a publisher served. Every other mark is private.
PUBLIC_ORIGINS = {None, "publisher_new_address", "earlier_download"}


def drop(folder: Path) -> int:
    dropped = 0
    for note in sorted(folder.glob("*.json")):
        try:
            origin = json.loads(note.read_text(encoding="utf-8")).get("restored_from")
        except (OSError, ValueError, AttributeError):
            continue
        if origin not in PUBLIC_ORIGINS:
            note.with_suffix(".pdf").unlink(missing_ok=True)
            note.unlink()
            dropped += 1
    return dropped


if __name__ == "__main__":
    print(f"Private copies kept out of the shared cache: {drop(Path(sys.argv[1]))}")
