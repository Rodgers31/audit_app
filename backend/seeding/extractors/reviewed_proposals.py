"""Source-checked repair receipts.

``approve`` is chosen by name and never by a nightly default. ``standing_review``
is the one exception, and it is narrower than a name: it answers only for one
exact PDF, one exact set of new findings, and old rows that are all on the list
approved with the pull request that added it. Anything else still stops and
asks for a review.
"""
import json
from pathlib import Path

from .reconciliation import _digest, _row, IncompleteExtraction

REVIEW_IDS = ("oag-2542-20261026",)


def without_binding(row):
    # Acquisition time changes on a fresh verified download. The extractor's
    # actual read and validate_candidates still bind it to the exact source.
    # Retain every other payload, page and confidence field in the digest.
    return {**row, "payload": {
        k: v for k, v in row["payload"].items()
        if k != "pdf_artifact_binding_v1"
    }}


def approve(proposal, rows, review_id):
    if type(review_id) is not str or review_id not in REVIEW_IDS:
        raise IncompleteExtraction("unknown source-checked reconciliation review")
    manifest = json.loads((Path(__file__).parent / "reviews" / (review_id + ".json")).read_text())
    from ..pdf_artifact import BINDING_KEY, valid_binding
    for row in rows:
        binding = row.extracted_json.get(BINDING_KEY)
        if (not valid_binding(binding)
                or binding["artifact"]["sha256"] != proposal["source_sha256"]
                or binding["artifact"]["md5"] != proposal["source_md5"]
                or binding["artifact"]["source_document_id"] != proposal["document_id"]
                or binding["artifact"]["source_url"] != proposal["source_url"]):
            raise IncompleteExtraction("source-checked review requires every actual PDF binding")
    snapshot = {k: v for k, v in proposal.items() if k != "candidate_sha256"}
    snapshot["revised_rows"] = [
        {**r, "after": without_binding(r["after"])}
        for r in proposal["revised_rows"]
    ]
    if (_digest(snapshot) != manifest["proposal_content_sha256"]
            or _digest([without_binding(_row(r)) for r in rows])
            != manifest["candidate_content_sha256"]):
        raise IncompleteExtraction("source-checked review differs from current reconciliation")
    return {"proposal": proposal, "source_complete": True,
            "reason": manifest["reason"], "review_id": review_id,
            "review_manifest_sha256": _digest(manifest)}


#: The whole-report read of the 2024/25 national volume. The first reading
#: stopped at paragraph 999 of 2,819 and took 355 rows that are not findings.
NATIONAL_FULL_READ = "oag-national-2024-25-full-read"


OLD_FIELDS = ("vote", "paragraph_no", "finding_text", "pdf_page")
NEW_FIELDS = (*OLD_FIELDS, "title", "heading", "subreport", "opinion", "severity")


def row_digest(row, fields):
    """What a row says, without its database id, spacing or confidence."""
    payload = row["payload"]
    return _digest([" ".join(str(payload.get(k) or "").split()) for k in fields])


def candidate_digest(rows):
    """The new findings as a set: their order in the file does not matter."""
    return _digest(sorted(row_digest(_row(row), NEW_FIELDS) for row in rows))


def standing_review(proposal, rows):
    """A review for the national re-read, or None when it is not exactly that."""
    path = Path(__file__).parent / "reviews" / (NATIONAL_FULL_READ + ".json")
    if proposal["extractor"] != "oag_blue_book" or not path.is_file():
        return None
    manifest = json.loads(path.read_text(encoding="utf-8"))
    old = [*proposal["retired_rows"], *(r["before"] for r in proposal["revised_rows"])]
    if (proposal["source_sha256"] != manifest["source_sha256"]
            or candidate_digest(rows) != manifest["candidate_sha256"]
            or not {row_digest(r, OLD_FIELDS) for r in old} <= set(manifest["reviewed_old_rows"])):
        return None
    return {"proposal": proposal, "source_complete": True,
            "reason": manifest["reason"], "review_id": NATIONAL_FULL_READ,
            "review_manifest_sha256": _digest(manifest)}
