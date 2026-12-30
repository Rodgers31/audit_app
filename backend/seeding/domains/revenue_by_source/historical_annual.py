"""Source-bound receipt adapter for the KRA FY 2023/24 press and print editions."""

from decimal import Decimal, ROUND_HALF_UP
from datetime import date
from hashlib import sha256
import json
from pathlib import Path
import re

from bs4 import BeautifulSoup
from sqlalchemy import select

from models import Extraction
from services.response_receipts import copy_receipt, response_receipt, seal_receipt
from ...native_report_authority import retained_body
from .annual_publication import AnnualArtifacts, NAMES, cell_identity, print_transform, retained
from .kra_discovery import ANNUAL_TOTALS, CUSTOMS_HEAD

PRESS_URL = "https://www.kra.go.ke/news-center/press-release/2122-kra-records-11-1-growth-in-revenue-collection"
INFOGRAPHIC_URL = "https://www.kra.go.ke/images/publications/ANNUAL-REVENUE-PERFORMANCE-FY-2023-2024.-080724.pdf"
PRESS_EXTRACTOR = "kra-annual-press-comparison-v1"
REPORT_EXTRACTOR = "kra-annual-report-comparison-v1"
CONFLICT_PERIOD = "FY 2024/25"
_REVIEW = json.loads(Path(__file__).with_name("kra_fy2023_24_infographic.json").read_text())
_PRESS_NONCES = (
    re.compile(rb'(<input id="token" type="hidden" name=")([a-f0-9]{32})(" value="1" />)'),
    re.compile(rb'("csrf\.token":")([a-f0-9]{32})(")'),
)
_AMOUNT = re.compile(r"Kshs\. ([0-9]+\.[0-9]{3}) (Trillion|Billion)")
_MEASURES = {
    CUSTOMS_HEAD: "Customs departmental collections, including agency levies",
    "VAT": "Domestic VAT",
    "Excise Duty": "Domestic excise",
}


def _press_observations(body: bytes, review=None) -> list[dict]:
    review = _REVIEW if review is None else review
    # This archived Joomla page changes exactly two copies of a per-request
    # nonce. Everything else, including the whole article, remains byte-pinned.
    tokens = [[match[2] for match in pattern.finditer(body)] for pattern in _PRESS_NONCES]
    if len(tokens[0]) != 1 or tokens[0] != tokens[1]:
        raise ValueError("KRA press page has an unsupported response nonce shape")
    edition = body
    for pattern in _PRESS_NONCES:
        edition = pattern.sub(lambda match: match[1] + b"0" * 32 + match[3], edition)
    edition_digest = sha256(edition).hexdigest()
    if edition_digest != review["press_edition_sha256"]:
        raise ValueError("KRA press edition has changed")

    soup = BeautifulSoup(body, "html.parser")
    articles = soup.select(".blog-content")
    dates = [p.get_text(" ", strip=True) for p in soup.select(".bottom-wrapper p")
             if p.get_text(" ", strip=True).startswith("PRESS RELEASE")]
    published = date.fromisoformat(review["press_publication_date"]).strftime("%d/%m/%Y")
    if len(articles) != 1 or dates != [f"PRESS RELEASE {published}"]:
        raise ValueError("KRA press date and article scope could not be verified")
    paragraphs = [" ".join(p.stripped_strings) for p in articles[0].find_all("p")]
    observations = []
    for name, source in review["cells"].items():
        matches = [(index, text) for index, text in enumerate(paragraphs, 1)
                   if text.startswith(source["press_prefix"])]
        if len(matches) != 1:
            raise ValueError("KRA press collection paragraph is missing or ambiguous")
        index, chunk = matches[0]
        amount = _AMOUNT.search(chunk)
        if amount is None:
            raise ValueError("KRA press collection amount was not found")
        cell = {
            "raw_value": amount[1],
            "raw_unit": f"{amount[2].lower()}_KES",
            "locator": {
                "edition": review["period"], "cell": source["field"], "paragraph": index,
                "publication_date": review["press_publication_date"], "edition_sha256": edition_digest,
            },
        }
        observations.append(_observation(review["period"], name, cell))
    return observations


def _report_observations(body: bytes, review=None) -> list[dict]:
    review = _REVIEW if review is None else review
    # The one-page infographic has no usable text layer. This transcription
    # applies only to its reviewed exact bytes and physical page/cell boxes.
    if (len(body) != review["infographic_bytes"]
            or not body.startswith(b"%PDF-") or sha256(body).hexdigest() != review["infographic_sha256"]):
        raise ValueError("KRA infographic bytes differ from the reviewed edition")
    return [_observation(review["period"], name, {
        "raw_value": source["raw_value"], "raw_unit": source["raw_unit"],
        "locator": {"edition": review["period"], "page": 1, "cell": source["field"],
                    "box_per_thousand": source["box_per_thousand"]},
    }) for name, source in review["cells"].items()]


def _observation(period, name, cell):
    return {"identity": cell_identity(period, name), **cell, "transformation": print_transform(cell)}


def _body(receipt, url, media):
    if receipt.get("request_url") != url or receipt.get("response_url") != url:
        raise ValueError("KRA historical comparison requires the exact official locator")
    return retained_body(receipt, "revenue_by_source", media)


def _acquire(client, url, media, parser, parse, *, max_bytes):
    response = client.get(url, cache=False, max_seconds=25, max_bytes=max_bytes, allowed_hosts={"www.kra.go.ke"})
    receipt = response_receipt(response, client.receipt_store, source_kind="pdf" if media == "application/pdf" else "web")
    observations = parse(_body(receipt, url, media))
    return seal_receipt(copy_receipt(receipt, parser_version=parser), observations)


def validate_artifacts(artifacts) -> None:
    """Bind the writer's independent comparison to these exact source bytes."""
    if (artifacts.fiscal_year != _REVIEW["period"] or artifacts.source_url != PRESS_URL
            or not retained(artifacts.web) or not retained(artifacts.report)
            or artifacts.web["observations"] != _press_observations(_body(artifacts.web, PRESS_URL, "text/html"))
            or artifacts.report["observations"] != _report_observations(
                _body(artifacts.report, INFOGRAPHIC_URL, "application/pdf"))):
        raise ValueError("KRA FY 2023/24 observations differ from the reviewed publisher artifacts")
    _agreed_cells(artifacts)


def _agreed_cells(artifacts):
    comparisons = artifacts.comparisons()
    if set(comparisons) != set(NAMES) or any(cell["status"] != "matched" for cell in comparisons.values()):
        raise ValueError("KRA FY 2023/24 requires agreement on all eight reviewed issuer cells")
    return comparisons


def previous_receipt(session, source_document_id, current, *, extractor, parse_press=_press_observations):
    """Verify and preserve an existing historical source's immutable extraction."""
    rows = session.scalars(select(Extraction).where(
        Extraction.source_document_id == source_document_id, Extraction.extractor == extractor,
    ).limit(2).execution_options(populate_existing=True)).all()
    if not rows:
        return None
    if len(rows) != 1:
        raise ValueError("KRA historical receipt is ambiguous")
    row = rows[0]
    prior = row.extracted_json.get("response_receipt") if isinstance(row.extracted_json, dict) else None
    prior_check = prior.get("byte_check") if isinstance(prior, dict) else None
    if (not isinstance(prior, dict)
            or any(prior.get(key) != current[key] for key in (
                "request_url", "response_url", "status", "parser_version", "observations", "source_kind",
            )) or not isinstance(prior_check, dict) or prior_check.get("status") != "matched"
            or prior_check.get("sha256") != prior.get("digest")):
        raise ValueError("KRA historical receipt differs from the reviewed edition")
    if extractor == REPORT_EXTRACTOR:
        # Acquisition already rechecked this exact PDF object from storage.
        if any(prior.get(key) != current[key] for key in ("digest", "byte_size", "storage_key")):
            raise ValueError("KRA historical infographic receipt does not bind the reviewed object")
        return row.id, prior["digest"]
    # Keep the original full response and public citation across nonce rotations.
    body = current._store.read(prior["storage_key"])
    if (len(body) != prior.get("byte_size") or sha256(body).hexdigest() != prior.get("digest")
            or parse_press(body) != current["observations"]):
        raise ValueError("KRA historical press receipt bytes do not match")
    return row.id, prior["digest"]


def fetch_reviewed_annual(client):
    press = _acquire(client, PRESS_URL, "text/html", PRESS_EXTRACTOR, _press_observations, max_bytes=2 * 1024 * 1024)
    print_report = _acquire(client, INFOGRAPHIC_URL, "application/pdf", "kra-annual-fy2023-24-reviewed-infographic-v1",
                            _report_observations, max_bytes=_REVIEW["infographic_bytes"])
    artifacts = AnnualArtifacts(_REVIEW["period"], PRESS_URL, press, print_report, web_kind="press")
    rows = []
    comparisons = _agreed_cells(artifacts)
    for name in NAMES:
        amount = comparisons[name]["press"]["amount_billion_kes"]
        rows.append({
            "fiscal_year": artifacts.fiscal_year, "revenue_type": name,
            "amount_billion_kes": str(Decimal(amount).quantize(Decimal(".01"), rounding=ROUND_HALF_UP)),
            "basis": "published", "category": "total" if name in ANNUAL_TOTALS else "tax",
            "measure": _MEASURES.get(name, name), "publisher": "Kenya Revenue Authority",
            "source_url": PRESS_URL, "source_title": "KRA Records 11.1% Growth in Revenue Collection",
            "source": {
                "url": PRESS_URL, "version": "press_release", "period": artifacts.fiscal_year,
                "stated_amount_billion_kes": amount, "publication_date": None,
                "retrieved_at": print_report["acquired_at"],
            },
            "_annual_artifacts": artifacts,
        })
    return rows
