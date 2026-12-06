"""One way to ask "what is Kenya's population?".

`GET /budget/enhanced` reported `total_population: 907,025,674` — roughly
sixteen times the real figure — because it did:

    db.query(func.sum(PopulationData.total_population)).scalar()

`population_data` holds one row per county PER YEAR plus national rows, so that
sums 47 counties across every year they were seeded and adds the national totals
on top. Everything derived from it inherited the error: `per_capita_budget_kes`
came out at KES 6,048 against a true figure near KES 98,000.

The same shape sat in the county fallback on /economic/population/latest: it
summed county rows across all years while separately taking max(year), so the
year it reported and the population it reported came from different populations
of rows.

Scoping that sum to one year fixed the arithmetic but not the premise, and the
fallback has since been removed outright. Measured against production on
2026-09-07 (issue #190), it had no year in which it returned Kenya's
population:

  * ``entity_id IS NOT NULL`` is not "county". ``population_data`` holds two
    rows attributed to the National Government ENTITY (id 73) as well as the 47
    county rows, so at 2019 — the only year with a full county set — the sum was
    47,564,296 (the 47 counties) + 47,564,296 (id=64, the same national figure
    again) = 95,128,592. Exactly twice Kenya's population, from a year that
    covers every county.

  * ``MAX(year)`` was 2026, which is population_data id=69: National Government,
    total_population 82, no source document. The sum at that year was 82.
    Callers dividing by it would have produced per-capita figures roughly
    580,000,000x too large.

A "does this year cover a plausible number of counties?" guard was considered
and rejected: it waves the first case through, because 2019 does cover all 47.
Repairing the filter as well would give a fallback that is arithmetically
sound and still a second, unsourced derivation of a figure the primary series
already publishes with provenance — so absence is returned instead. Callers
must say why the figure is missing rather than substitute one; see
``routers/economic.py`` and ``main.py``'s ``/budget/enhanced``.

Credibility audit F29; issue #190.
"""

from __future__ import annotations

import logging
from typing import Optional, Tuple

from models import PopulationData

logger = logging.getLogger(__name__)


def latest_national_population(db) -> Tuple[Optional[int], Optional[int]]:
    """Kenya's population and the year it describes, or ``(None, None)``.

    The only source is the newest national row (``entity_id IS NULL``) — the
    series KNBS and the World Bank publish, which is what
    ``/api/v1/economic/population/latest`` serves.

    There is deliberately no fallback. Never returns 0 for "unknown", and now
    never returns a county sum either: a caller dividing by this must be able
    to tell absence from a measurement, and the sum was neither.
    """
    national = national_population_row(db)
    if national and national.total_population:
        return int(national.total_population), national.year

    logger.warning(
        "No national population row (entity_id IS NULL) in population_data; "
        "reporting absence. Reseed with: python -m seeding.cli seed --domain population"
    )
    return None, None


WDI_POPULATION_KEY = "world_bank_population_v1"
WDI_POPULATION_EXTRACTOR = "world-bank-population-v1"
WDI_POPULATION_URL = "https://data.worldbank.org/indicator/SP.POP.TOTL?locations=KE"
WDI_POPULATION_TITLE = "World Bank World Development Indicators"
WDI_POPULATION_FIELDS = {
    "total_population": "SP.POP.TOTL",
    "male_population": "SP.POP.TOTL.MA.IN",
    "female_population": "SP.POP.TOTL.FE.IN",
}
WDI_COMPONENT_FIELDS = ("male_population", "female_population")
CENSUS_POPULATION_SHA256 = "740093a7e0d3a2f34bc85bebfe343c3b45e6b8401a394470f191d281b280ae4e"
CENSUS_POPULATION_URL = (
    "https://www.knbs.or.ke/wp-content/uploads/2023/09/"
    "2019-Kenya-population-and-Housing-Census-Volume-1-Population-By-County-And-Sub-County.pdf#page=17"
)
CENSUS_POPULATION_SOURCE_URLS = frozenset({
    CENSUS_POPULATION_URL.split("#", 1)[0],
    "https://repository.knbs.or.ke/server/api/core/bitstreams/4ec8e85f-c86c-45b0-bb62-6b926e6b5c45/content",
})
CENSUS_POPULATION_BASIS = "de_facto_count_at_2019_census_reference_night"


def wdi_population_source(db, row, field="total_population", *, refresh_identity_map=False):
    """Validate the stored receipt association for one displayed national estimate."""
    import re
    from datetime import date, datetime
    from models import Country, Extraction, SourceDocument

    if row is None or row.entity_id is not None or not isinstance(row.meta, dict):
        return None
    authority = row.meta.get(WDI_POPULATION_KEY)
    if not isinstance(authority, dict) or not isinstance(authority.get("fields"), dict):
        return None
    proof = authority["fields"].get(field)
    if not isinstance(proof, dict):
        return None
    value = getattr(row, field)
    digest, extraction_id, source_id = (proof.get(key) for key in ("digest", "extraction_id", "source_document_id"))
    if (type(value) is not int or value < 0 or proof.get("value") != value
            or type(extraction_id) is not int or type(source_id) is not int
            or not isinstance(digest, str) or not re.fullmatch(r"[0-9a-f]{64}", digest)):
        return None
    total = field == "total_population"
    if total and (digest, extraction_id, source_id) != (row.source_hash, row.extraction_id, row.source_document_id):
        return None
    indicator = WDI_POPULATION_FIELDS[field]
    url = f"https://data.worldbank.org/indicator/{indicator}?locations=KE"
    refresh = {"populate_existing": True} if refresh_identity_map else {}
    doc = row.source_document if total and not refresh else db.get(SourceDocument, source_id, **refresh)
    if doc is None or doc.publisher != "World Bank" or doc.title != WDI_POPULATION_TITLE or doc.url != url:
        return None
    country = db.get(Country, doc.country_id, **refresh) if refresh else doc.country
    if country is None or country.iso_code != "KEN":
        return None
    extraction = db.get(Extraction, extraction_id, **refresh)
    if (extraction is None or extraction.source_document_id != doc.id
            or extraction.extractor != WDI_POPULATION_EXTRACTOR or extraction.page_number is not None
            or not isinstance(extraction.extracted_json, dict)):
        return None
    receipt = extraction.extracted_json.get("response_receipt")
    if not isinstance(receipt, dict) or not isinstance(receipt.get("byte_check"), dict):
        return None
    total_release, acquired = authority.get("release"), receipt.get("acquired_at")
    # Earlier writers stored one release for all fields. Their exact manifests
    # must agree with that release before a later total can retain a component.
    release = proof.get("release", total_release)
    try:
        acquisition = datetime.fromisoformat(acquired)
        observed = date.fromisoformat(release)
        if (acquisition.tzinfo is None or observed.isoformat() != release or observed > acquisition.date()
                or observed > date.fromisoformat(total_release) or (total and release != total_release)):
            return None
    except (TypeError, ValueError):
        return None
    locator = proof.get("locator")
    if (not isinstance(locator, dict) or locator.get("indicator") != indicator
            or locator.get("country") != "KEN" or locator.get("date") != str(row.year)
            or not isinstance(locator.get("json_path"), str)
            or not re.fullmatch(r"\$\[1\]\[\d+\]\.value", locator["json_path"])):
        return None
    if (receipt.get("status") != 200 or receipt.get("source_kind") != "api"
            or receipt.get("digest") != digest or receipt.get("storage_key") != digest
            or receipt["byte_check"].get("status") != "matched" or receipt["byte_check"].get("sha256") != digest
            or not isinstance(receipt.get("observations"), list)):
        return None
    identity = {"measure": field, "entity_id": None, "geography": "KEN", "period": str(row.year),
                "unit": "persons", "basis": "annual_population_estimate", "dimensions": {"dataset": "2", "release": release}}
    matches = [item for item in receipt["observations"] if isinstance(item, dict) and item.get("identity") == identity]
    if len(matches) != 1 or matches[0].get("locator") != locator or matches[0].get("raw_value") != str(value):
        return None
    return {
        "publisher": doc.publisher, "title": doc.title, "url": doc.url, "year": row.year,
        "basis": "annual_population_estimate", "unit": "persons", "dataset": indicator,
        "release": release, "acquired_at": acquired, "sha256": digest, "locator": locator["json_path"],
    }


def census_population_source(db, row):
    """Cite the checked row in the exact reviewed Table 2.2 census edition."""
    from models import EntityType, Extraction
    from services.county_identity import official_county_code

    if row is None or row.entity_id is None or row.year != 2019 or row.source_hash != CENSUS_POPULATION_SHA256:
        return None
    doc, entity = row.source_document, row.entity
    if (
        doc is None or doc.publisher != "Kenya National Bureau of Statistics" or doc.url not in CENSUS_POPULATION_SOURCE_URLS
        or doc.country is None or doc.country.iso_code != "KEN"
        or entity is None or entity.type != EntityType.COUNTY or entity.country_id != doc.country_id
        or row.source_page != 17 or not row.extraction_id
    ):
        return None
    extraction = db.get(Extraction, row.extraction_id)
    if (extraction is None or extraction.source_document_id != doc.id or extraction.page_number != 17
            or extraction.extractor != "knbs_census_population" or not isinstance(extraction.extracted_json, dict)):
        return None
    payload = extraction.extracted_json
    counties = payload.get("counties")
    code = official_county_code(entity.canonical_name)
    if (payload.get("census_year") != 2019 or payload.get("table") != "2.2 Distribution of Population by Sex and County"
            or payload.get("national_total") != 47_564_296
            or not isinstance(counties, list) or len(counties) != 47 or not code):
        return None
    by_code = {official_county_code(item.get("county", "")): item for item in counties if isinstance(item, dict)}
    if None in by_code or len(by_code) != 47:
        return None
    matched = by_code.get(code)
    if (matched is None or matched.get("total") != row.total_population or matched.get("male") != row.male_population
            or matched.get("female") != row.female_population
            or not isinstance(row.meta, dict) or matched.get("intersex") != row.meta.get("intersex_population")):
        return None
    return {
        "publisher": doc.publisher, "title": doc.title, "url": CENSUS_POPULATION_URL, "year": row.year,
        "basis": CENSUS_POPULATION_BASIS, "unit": "persons", "dataset": "knbs_census_2019",
        "release": "2019-11", "sha256": row.source_hash, "locator": f"Table 2.2, {matched['county']}", "page": 17,
    }


def county_census_rows(db, entity_ids):
    """Keep the reviewed census year separate from later estimates or other bases."""
    return {
        row.entity_id: row for row in db.query(PopulationData).filter(
            PopulationData.entity_id.in_(entity_ids), PopulationData.year == 2019,
        ).all()
    }


def national_population_row(db, *, year=None):
    """Prefer the newest receipt-bound annual estimate and keep legacy values provisional."""
    from datetime import datetime, timezone

    query = db.query(PopulationData).filter(
        PopulationData.entity_id.is_(None), PopulationData.total_population >= 5_000_000,
    )
    if year is not None:
        query = query.filter(PopulationData.year == year)
    rows = query.order_by(PopulationData.year.desc(), PopulationData.id.desc()).all()
    for row in rows:
        if wdi_population_source(db, row):
            return row
    for row in rows:
        meta = row.meta if isinstance(row.meta, dict) else {}
        if (row.source_document_id is None and 1900 <= row.year <= datetime.now(timezone.utc).year
                and not any(key in meta for key in (WDI_POPULATION_KEY, "census_year", "table"))
                and meta.get("dataset_id") in (None, "SP.POP.TOTL")
                and meta.get("source") in (None, f"World Bank Development Indicators ({row.year})")
                and meta.get("source_url") in (None, WDI_POPULATION_URL)):
            return row
    return None


def annual_budget_population(db, fiscal_year):
    """Use the estimate for a complete fiscal year's closing calendar year."""
    import re

    match = re.fullmatch(r"FY\s*(\d{4})/(\d{2}|\d{4})", fiscal_year or "", re.IGNORECASE)
    if not match:
        return None, None
    closing_year = int(match[1]) + 1
    if not str(closing_year).endswith(match[2]):
        return None, None
    row = national_population_row(db, year=closing_year)
    source = wdi_population_source(db, row)
    return (row.total_population, source) if source else (None, None)
