"""Live county population, from the census itself.

Replaces the county half of this domain, which had three routes to a figure
and no route to a source:

* ``enhanced_county_data.json`` — bootstrap's fixture, 377 days old, whose own
  metadata calls its contents "realistic estimates". It supplied all 47
  counties and cited nothing.
* ``real_data_fetcher._get_2019_census_data()`` — a dict typed into a module
  that advertises fetching from KNBS.
* one live PDF read that produced twelve rows, all labelled Samburu, with
  years 130 through 897.

This module reads Table 2.2 of the census volume, gates it on the table's own
arithmetic, and writes rows that carry the document, the page and the
extraction they came from.

WHAT CHANGES, IN FIGURES
------------------------
46 of the 47 populations are unchanged — the fixture's numbers were the census
numbers, they simply could not be shown to be. The exception is Mandera, which
the fixture put at 1,200,890 against the census's 867,457 (434,976 male +
432,444 female + 37 intersex, Table 2.2). So this also corrects a county the
fixture had wrong by a third of a million people while labelling it
"Kenya Census 2019".
"""

from __future__ import annotations

import hashlib
import logging
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import List, Optional

from models import Country, DocumentType, Entity, EntityType, Extraction, PopulationData
from services.county_identity import official_county_code
from services.population import CENSUS_POPULATION_BASIS as CENSUS_BASIS, CENSUS_POPULATION_SHA256 as CENSUS_VOLUME_I_SHA256
from services.receipt_store import configured_receipt_store
from sqlalchemy import select
from sqlalchemy.orm import Session

from ...config import SeedingSettings
from ...extractors.knbs_census_population import (
    CENSUS_YEAR,
    EXTRACTOR_ID,
    CensusPopulation,
    CensusPopulationError,
    CountyPopulation,
    extract_census_population,
)
from ...fetch_documents import fetch_document
from ...http_client import SeedingHttpClient
from ...isolated_parser import isolated

logger = logging.getLogger("seeding.population.census_counties")

#: 2019 Kenya Population and Housing Census, Volume I: Population by County
#: and Sub-County (KNBS, November 2019). The publisher repository serves
#: the same PDF bytes as the original upload at www.knbs.or.ke.
CENSUS_VOLUME_I_URL = (
    "https://repository.knbs.or.ke/server/api/core/bitstreams/"
    "4ec8e85f-c86c-45b0-bb62-6b926e6b5c45/content"
)
CENSUS_TITLE = (
    "2019 Kenya Population and Housing Census Volume I: "
    "Population by County and Sub-County"
)
PUBLISHER = "Kenya National Bureau of Statistics"
CENSUS_PDF_PAGE = 17

#: A census is decennial. Re-downloading a document that cannot change for
#: years is bandwidth spent to learn nothing, so the cache holds it for a
#: month; ``fetch_document`` still notices if the publisher re-issues it.
CACHE_TTL_SECONDS = 30 * 24 * 3600


@dataclass
class CensusLoadStats:
    processed: int = 0
    created: int = 0
    updated: int = 0
    skipped: int = 0
    quarantine_reason: Optional[str] = None
    errors: Optional[List[str]] = None

    def __post_init__(self) -> None:
        if self.errors is None:
            self.errors = []


@isolated("path", types=(CensusPopulation, CountyPopulation), errors=(CensusPopulationError,))
def read_census_counties(path: Path) -> CensusPopulation:
    """Extract Table 2.2 from the downloaded volume."""
    import pdfplumber

    with pdfplumber.open(path) as pdf:
        return extract_census_population(pdf)


def load_census_population(
    session: Session,
    client: SeedingHttpClient,
    settings: SeedingSettings,
    *,
    country_id: int,
    dry_run: bool = False,
) -> CensusLoadStats:
    """Fetch, extract and persist the county populations.

    Every failure quarantines: the reason is recorded and NO row is written.
    Half a census is not a census — a partial write would leave some counties
    on derived figures and the rest on the fixture, with nothing saying which
    is which.
    """
    # fetch_document updates the source record even when the bytes are later
    # refused. Roll those updates back with any incomplete census batch.
    with session.begin_nested() as batch:
        stats = _load_census_population(session, client, settings, country_id, dry_run)
        if stats.quarantine_reason or dry_run:
            batch.rollback()
    return stats


def _load_census_population(session, client, settings, country_id, dry_run):
    stats = CensusLoadStats()

    doc = fetch_document(
        session,
        client,
        settings,
        url=CENSUS_VOLUME_I_URL,
        country_id=country_id,
        publisher=PUBLISHER,
        title=CENSUS_TITLE,
        doc_type=DocumentType.REPORT,
        dataset_id="knbs_census_2019",
    )
    if not doc.file_path or not Path(doc.file_path).exists():
        stats.quarantine_reason = "census_pdf_not_downloaded"
        stats.errors.append(f"{CENSUS_VOLUME_I_URL} produced no local file")
        return stats
    if doc.publisher != PUBLISHER or doc.country_id != country_id or doc.url != CENSUS_VOLUME_I_URL:
        stats.quarantine_reason = "census_source_identity_conflict"
        stats.errors.append("The census source does not match the reviewed KNBS registration")
        return stats

    raw_pdf = Path(doc.file_path).read_bytes()
    source_hash = hashlib.sha256(raw_pdf).hexdigest()
    if source_hash != CENSUS_VOLUME_I_SHA256:
        stats.quarantine_reason = "census_edition_unreviewed"
        stats.errors.append("KNBS census bytes differ from the reviewed edition")
        return stats

    try:
        # Bind the parser to the bytes just hashed even if the URL cache is
        # replaced by a concurrent download.
        with TemporaryDirectory(prefix="auditgava-census-edition-") as directory:
            snapshot = Path(directory) / "volume-i.pdf"
            snapshot.write_bytes(raw_pdf)
            result = read_census_counties(snapshot)
    except CensusPopulationError as exc:
        stats.quarantine_reason = exc.reason
        stats.errors.append(str(exc))
        logger.warning("census population quarantined: %s", exc)
        return stats

    if result.page != CENSUS_PDF_PAGE or len(result.counties) != 47:
        stats.quarantine_reason = "incomplete_census_table"
        stats.errors.append("The reviewed census table requires all 47 county rows on PDF page 17")
        return stats

    # Resolve by canonical county identity, never the historical slug format.
    # Bootstrap creates code-suffixed slugs; existing production uses -county.
    # Use the same country lock as the national writer for same-domain runs.
    session.scalar(select(Country.id).where(Country.id == country_id).with_for_update())
    entities = {}
    duplicates = set()
    for entity in session.execute(
        select(Entity).where(
            Entity.country_id == country_id, Entity.type == EntityType.COUNTY
        )
    ).scalars():
        code = official_county_code(entity.canonical_name)
        if code is None:
            continue
        if code in entities:
            duplicates.add(code)
        entities[code] = entity
    unresolved = sorted(
        c.county
        for c in result.counties
        if official_county_code(c.county) is None
        or official_county_code(c.county) not in entities
        or official_county_code(c.county) in duplicates
    )
    if unresolved:
        stats.quarantine_reason = "county_entities_unresolved"
        stats.errors.append(
            f"County identity missing or ambiguous: {', '.join(unresolved)}"
        )
        return stats

    # The download cache is keyed by URL and may be replaced by a future
    # response. Keep the checked edition in the immutable receipt store.
    try:
        store = getattr(client, "receipt_store", None) or configured_receipt_store(settings)
        put_and_read = getattr(store, "put_and_read", None)
        if callable(put_and_read):
            retained_key, retained_bytes = put_and_read(raw_pdf)
        else:
            retained_key = store.put(raw_pdf)
            retained_bytes = store.read(retained_key)
        if retained_key != source_hash or retained_bytes != raw_pdf:
            raise ValueError("Census receipt readback differs")
    except Exception as exc:
        stats.quarantine_reason = "census_retention_unconfirmed"
        stats.errors.append(f"Could not confirm the immutable census receipt ({type(exc).__name__})")
        return stats

    extracted = {
        "table": "2.2 Distribution of Population by Sex and County",
        "census_year": CENSUS_YEAR,
        "national_total": result.national_total,
        "checks": result.checks,
        "counties": [
            {"county": c.county, "male": c.male, "female": c.female,
             "intersex": c.intersex, "total": c.total}
            for c in result.counties
        ],
        "sha256": source_hash,
        "population_basis": CENSUS_BASIS,
        "retained_sha256": retained_key,
        "census_edition": "2019-11",
    }
    extraction = session.scalar(select(Extraction).where(
        Extraction.source_document_id == doc.id, Extraction.page_number == result.page,
        Extraction.extractor == EXTRACTOR_ID,
        Extraction.extracted_json["sha256"].as_string() == source_hash,
    ).order_by(Extraction.id.desc()))
    if extraction is not None and extraction.extracted_json != extracted:
        stats.quarantine_reason = "conflicting_census_extraction"
        stats.errors.append("Existing extraction differs from the same reviewed census bytes")
        return stats
    if extraction is None:
        extraction = Extraction(
            source_document_id=doc.id, page_number=result.page, extractor=EXTRACTOR_ID,
            extracted_json=extracted, confidence=1.0,
        )
        session.add(extraction)
        session.flush()

    existing = {
        (row.entity_id, row.year): row
        for row in session.execute(
            select(PopulationData).where(
                PopulationData.entity_id.in_([e.id for e in entities.values()]),
                PopulationData.year == CENSUS_YEAR,
            )
        )
        .scalars()
        .all()
    }

    for county in result.counties:
        stats.processed += 1
        entity = entities[official_county_code(county.county)]
        row = existing.get((entity.id, CENSUS_YEAR))
        values = {
            "total_population": county.total,
            "male_population": county.male,
            "female_population": county.female,
            "source_document_id": doc.id,
            "source_page": result.page,
            "extraction_id": extraction.id,
            "page_ref": f"p. {result.page}",
            "confidence": 1.0,
            "source_hash": source_hash,
            "confidence_score": None,
            "basis": None,
            "publishable": False,
            "quarantine_reason": None,
            "rural_population": None,
            "urban_population": None,
            "population_density": None,
            "meta": {
                "census_year": CENSUS_YEAR,
                "intersex_population": county.intersex,
                "table": "2.2",
                "source_url": CENSUS_VOLUME_I_URL,
                "population_basis": CENSUS_BASIS,
            },
        }
        if row is None:
            session.add(PopulationData(entity_id=entity.id, year=CENSUS_YEAR, **values))
            stats.created += 1
        else:
            changed = False
            for attr, value in values.items():
                if getattr(row, attr) != value:
                    setattr(row, attr, value)
                    changed = True
            if changed:
                stats.updated += 1
            else:
                stats.skipped += 1

    session.flush()
    logger.info(
        "census population: %d counties (%d created, %d updated, %d unchanged) "
        "from doc %s p.%d",
        stats.processed,
        stats.created,
        stats.updated,
        stats.skipped,
        doc.id,
        result.page,
    )
    return stats
