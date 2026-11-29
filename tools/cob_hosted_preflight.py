"""Read-only replay of the Controller of Budget catalogue fallback."""

import hashlib
import json
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import httpx

from seeding.cob_cbirr import HTML_HEADERS, REPORTS_LISTING_URL, download_cbirr, list_cbirr_editions, parse_listing
from seeding.config import SeedingSettings
from seeding.domains.counties_budget.fetcher import _discover_latest_county_birr_via_html
from seeding.domains.national_budget import fetcher as national
from seeding.domains.national_budget.sector_expenditure import parse_sector_expenditure
from seeding.domains.pending_bills.fetcher import check_county_payables_entries, year_end_cbirr_links
from seeding.domains.stalled_projects.cob_parser import CbirrStalledProjectsParser
from seeding.http_client import SeedingHttpClient
from seeding.pdf_download import get_or_download_pdf
from seeding.pdf_parsers import CbirrYearEndPayablesParser, CoBQuarterlyReportParser


def receipt(**fields):
    print(json.dumps(fields, sort_keys=True), flush=True)


def catalogue_responses(client, primary, alternate):
    responses = {}
    for url in (primary, alternate):
        try:
            response = client.get(url, raise_for_status=False, headers=HTML_HEADERS, timeout=35.0)
        except httpx.HTTPError as exc:
            receipt(catalogue=url, transport_error=type(exc).__name__)
            response = httpx.Response(503, request=httpx.Request("GET", url))
        else:
            receipt(catalogue=url, http=response.status_code, mime=response.headers.get("content-type"),
                    size=len(response.content), sha256=hashlib.sha256(response.content).hexdigest())
        responses[url] = response
    responses[primary] = httpx.Response(200, text="<html><title>Under Maintenance</title></html>")
    return responses


def verify_county(client, settings):
    primary = settings.counties_budget_cob_reports_url
    responses = catalogue_responses(client, primary, REPORTS_LISTING_URL)
    alternate = responses[REPORTS_LISTING_URL]
    assert alternate.status_code == 200
    with patch.object(client, "get", side_effect=lambda url, **kwargs: responses[url]):
        discovered_at, editions = list_cbirr_editions(client, settings)
        assert discovered_at == REPORTS_LISTING_URL and editions
        latest = _discover_latest_county_birr_via_html(client, settings)
    eligible = {report.url for report in parse_listing(alternate.text)}
    annual = next(url for url in year_end_cbirr_links(alternate.text) if url in eligible)
    assert latest == editions[0].url
    receipt(discovery="passed", scope="county", edition_count=len(editions), latest=latest, annual=annual)
    county_pdf = download_cbirr(client, latest, settings).path
    county_budget = CoBQuarterlyReportParser(county_pdf).parse()
    stalled = CbirrStalledProjectsParser(county_pdf).parse()
    annual_pdf = county_pdf if annual == latest else download_cbirr(client, annual, settings).path
    payables = CbirrYearEndPayablesParser(annual_pdf).parse()
    check_county_payables_entries(payables, annual)
    county_count = len({row["county"] for row in county_budget})
    stalled_count = sum(row["kind"] == "county" for row in stalled)
    receipt(scope="county", parsed_counties=county_count, budget_rows=len(county_budget),
            pending_bills_counties=len(payables), stalled_projects_counties=stalled_count,
            latest_pdf_sha256=hashlib.sha256(county_pdf.read_bytes()).hexdigest())
    assert county_count == 47 and stalled_count == 47


def verify_national(client, settings):
    primary = settings.cob_birr_page_url
    responses = catalogue_responses(client, primary, national.NATIONAL_REPORTS_LISTING_URL)
    assert responses[national.NATIONAL_REPORTS_LISTING_URL].status_code == 200
    with patch.object(client, "get", side_effect=lambda url, **kwargs: responses[url]), patch.object(
        national, "_fetch_annual_sector_expenditure", return_value=([], "promoted verified separately"),
    ) as run_annual, patch.object(national, "_download_and_parse_ng_pdf", return_value=[]):
        national.fetch_national_budget_payload(client, settings)
        run_annual.assert_called_once()
        report = run_annual.call_args.args[2]
    receipt(discovery="passed", scope="national", annual=report.url, fiscal_year=report.fiscal_year)
    pdf = get_or_download_pdf(client, report.url, cache_dir=settings.cache_path / "pdfs",
                              ttl_seconds=settings.pdf_cache_ttl_seconds,
                              max_seconds=settings.pdf_download_timeout_seconds,
                              max_bytes=settings.pdf_download_max_bytes, connect_timeout_seconds=40.0)
    pages = {row["page"]: row["text"] for row in national._extract_page_texts(pdf)}
    period, annual = national.report_period(pages)
    result = parse_sector_expenditure(pages)
    receipt(scope="national", annual_cover=annual, fiscal_year=period, pages=len(pages),
            accepted_sectors=len(result.accepted), missing_sectors=result.missing,
            pdf_sha256=hashlib.sha256(pdf.read_bytes()).hexdigest())
    assert annual and period == report.fiscal_year and not result.missing


def main():
    check = {"county": verify_county, "national": verify_national}[sys.argv[1]]
    with TemporaryDirectory(prefix="cob-hosted-") as directory:
        root = Path(directory)
        settings = SeedingSettings(_env_file=None, storage_path=root / "storage", cache_path=root / "cache",
                                   log_path=root / "preflight.log", http_cache_enabled=False,
                                   live_pdf_fetch_enabled=True, max_retries=1)
        settings.ensure_directories()
        with SeedingHttpClient(settings) as client:
            check(client, settings)


if __name__ == "__main__":
    main()
