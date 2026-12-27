"""Finding the Auditor-General's reports.

The old site's listing and year-page strings are shapes seen on
www.oagkenya.go.ke on 2026-09-26. Those readers stay for the pinned edition
checks. The new site's shapes were seen on oagkenya.go.ke on 2026-12-22, with
267 reports, three of them ours.
"""

from __future__ import annotations

import threading
import time
from types import SimpleNamespace

import httpx
import pytest

from seeding import oag_discovery as od
from seeding.http_client import PdfDownloadIncomplete
from services.audit_report_links import reports as our_reports

LISTING_HTML = """
<a href="/2016-2017-county-government-audit-reports">2016/17</a>
<a href="/2018-2019-county-government-audit-reports/">2018/19</a>
<a href="/2020-2021-county-government-audit-reports">2020/21</a>
<a href="/2021-2022-county-government-audit-reports">2021/22</a>
<a href="/2023-2024-county-government-audit-reports">2023/24</a>
<a href="/2024-2025-county-government-audit-reports">2024/25</a>
<a href="/2024-2025-county-government-audit-reports/">again, with a slash</a>
<a href="https://www.oagkenya.go.ke/national-government-audit-reports/">national</a>
"""

FY2324 = od.YearPage(
    "2023/2024",
    "https://www.oagkenya.go.ke/2023-2024-county-government-audit-reports/",
)
FY2324_HTML = """
<a href="https://www.oagkenya.go.ke/wp-content/uploads/2025/02/GREEN-BOOK-ASSEMBLIES-2024-FINAL-01-April-2025-KLB.pdf">A</a>
<a href="https://www.oagkenya.go.ke/wp-content/uploads/2025/02/GREEN-BOOK-EXECUTIVES-2024-FINAL-5.3.2025-SIGNED.pdf">E</a>
<a href="https://www.oagkenya.go.ke/wp-content/uploads/2025/04/Auditor-Generals-summary-Report-on-County-Governments-2023-2024.pdf">S</a>
"""

FY2122 = od.YearPage(
    "2021/2022",
    "https://www.oagkenya.go.ke/2021-2022-county-government-audit-reports/",
)
FY2122_HTML = """
<a href="https://www.oagkenya.go.ke/wp-content/uploads/2023/07/AUDITOR-GENERAL-S-REPORT-ON-THE-COUNTY-GOVERNMENTS-COUNTY-EXECUTIVES-2021-2022-VOLUME-1.pdf">1</a>
<a href="https://www.oagkenya.go.ke/wp-content/uploads/2023/07/AUDITOR-GENERAL-S-REPORT-ON-THE-COUNTY-GOVERNMENTS-COUNTY-ASSEMBLES-2021-2022-VOLUME-2.pdf">2</a>
<a href="/wp-content/uploads/2023/10/County-Executive-of-Garissa-2021-2022-.pdf#new_tab">Garissa</a>
<a href="https://www.oagkenya.go.ke/wp-content/uploads/2023/10/County-Executive-of-Garissa-2021-2022-.pdf">Garissa again</a>
<a href="https://www.oagkenya.go.ke/wp-content/uploads/2023/11/County-Assemby-of-Garissa-2021-2022.pdf">misspelt</a>
"""


@pytest.mark.parametrize("status,origin,unavailable", [
    (503, od.OAG_ORIGIN, True),
    (502, od.OAG_ORIGIN, True),
    (httpx.ConnectTimeout, od.OAG_ORIGIN, True),
    (httpx.ReadTimeout, od.OAG_ORIGIN, True),
    (403, od.OAG_ORIGIN, True),
    (404, od.OAG_ORIGIN, False),
    (403, "https://unrelated.example", False),
    (503, "https://unrelated.example", False),
    (httpx.ConnectTimeout, "https://unrelated.example", False),
])
def test_county_and_national_discovery_record_only_the_official_site_not_answering(status, origin, unavailable):
    from seeding.domains.audits import fetcher

    class Publisher:
        def get(self, url, **_options):
            request = httpx.Request("GET", origin + httpx.URL(url).path)
            if not isinstance(status, int):
                raise status("timed out", request=request)
            return httpx.Response(status, request=request).raise_for_status()

    client = Publisher()
    client.head = client.get
    result = od.discover_county_audit_documents(client)
    assert len(result.errors) == 2
    assert result.documents == []
    assert result.unavailable_errors == (result.errors if unavailable else [])

    diagnostics = {"attempted_queries": 0, "successful_queries": 0, "failures": []}
    assert fetcher.discover_national_reports(client, diagnostics=diagnostics) == []
    assert diagnostics["successful_queries"] == 0
    assert diagnostics["attempted_queries"] == 1 and diagnostics["failures"] == result.errors
    assert diagnostics.get("unavailable_errors", []) == (diagnostics["failures"] if unavailable else [])


@pytest.mark.parametrize("make,unavailable", [
    (lambda cause: cause, True),
    (lambda cause: PdfDownloadIncomplete("stalled at 0 bytes", bytes_downloaded=0), False),  # address unknown
])
def test_a_download_that_dropped_counts_only_when_the_address_is_known(make, unavailable):
    cause = httpx.ReadTimeout("timed out", request=httpx.Request("GET", od.OAG_ORIGIN + "/report.pdf"))
    assert od.is_oag_service_unavailable(make(cause)) is unavailable
    dropped = PdfDownloadIncomplete("stalled at 0 bytes", bytes_downloaded=0)
    dropped.__cause__ = cause
    assert od.is_oag_service_unavailable(dropped)


class TestListing:
    def test_every_year_page_is_found_oldest_first_and_once(self):
        pages = od.parse_listing(LISTING_HTML)
        assert [p.fiscal_year for p in pages] == [
            "2016/2017",
            "2018/2019",
            "2020/2021",
            "2021/2022",
            "2023/2024",
            "2024/2025",
        ]
        assert all(p.url.endswith("/") for p in pages)

    def test_a_non_county_link_is_not_a_year_page(self):
        assert not any(
            "national" in p.url for p in od.parse_listing(LISTING_HTML)
        )


class TestYearPage:
    def test_a_volume_with_no_year_in_its_name_takes_the_pages_year(self):
        """GREEN-BOOK-EXECUTIVES-2024-FINAL-5.3.2025-SIGNED.pdf is FY2023/24.
        Its name has no fiscal-year span. OAG files it on the 2023-2024 page."""
        docs, conflicts = od.parse_year_page(FY2324_HTML, FY2324)
        by_kind = {d.kind: d for d in docs}
        assert conflicts == []
        assert by_kind["executives"].fiscal_year == "2023/2024"
        assert by_kind["executives"].filename.startswith("GREEN-BOOK-EXECUTIVES")
        assert by_kind["assemblies"].fiscal_year == "2023/2024"
        assert by_kind["summary"].fiscal_year == "2023/2024"

    def test_one_pdf_linked_twice_is_one_document(self):
        """The FY2021/22 page links Garissa's executive report relatively
        with #new_tab and absolutely. 96 hrefs, 95 documents."""
        docs, _ = od.parse_year_page(FY2122_HTML, FY2122)
        garissa = [d for d in docs if "Executive-of-Garissa" in d.url]
        assert len(garissa) == 1
        assert garissa[0].url == (
            "https://www.oagkenya.go.ke/wp-content/uploads/2023/10/"
            "County-Executive-of-Garissa-2021-2022-.pdf"
        )

    def test_a_filename_contradicting_its_page_is_not_filed_under_either(self):
        page_html = (
            '<a href="/wp-content/uploads/2024/04/'
            'GREEN-BOOK-COUNTY-EXECUTIVES-VOL-1-2022-2023-1.pdf">x</a>'
        )
        docs, conflicts = od.parse_year_page(page_html, FY2324)
        assert docs[0].fiscal_year is None
        assert "2022/2023" in docs[0].note and "2023/2024" in docs[0].note
        assert len(conflicts) == 1


class TestClassify:
    @pytest.mark.parametrize(
        "name, kind",
        [
            ("AUDITOR-GENERALS-REPORT-ON-COUNTY-GOVERNMENTS-COUNTY-EXECUTIVES-2024-2025-1.pdf", "executives"),
            ("AUDITOR-GENERALS-REPORT-ON-COUNTY-GOVERNMENTS-COUNTY-ASSEMBLIES-2024-2025-1.pdf", "assemblies"),
            ("AUDITOR-GENERALS-SUMMARY-REPORT-ON-COUNTY-GOVERNMENTS-2024-2025.pdf", "summary"),
            ("GREEN-BOOK-EXECUTIVES-2024-FINAL-5.3.2025-SIGNED.pdf", "executives"),
            ("GREEN-BOOK-COUNTY-ASSEMBLIES-VOL.-2-2022-2023.pdf", "assemblies"),
            # OAG's own spelling, FY2021/22 volume 2.
            ("AUDITOR-GENERAL-S-REPORT-ON-THE-COUNTY-GOVERNMENTS-COUNTY-ASSEMBLES-2021-2022-VOLUME-2.pdf", "assemblies"),
            ("REPORT-OF-THE-AUDITOR-GENERAL-FOR-THE-COUNTY-GOVERNMENTS-FOR-THE-YEAR-2020-2021-_VOLUME-I-COUNTY-EXECUTIVES-1.pdf", "executives"),
            ("County-Executive-of-Garissa-2021-2022-.pdf", "single_entity"),
            ("COUNTY-ASSEMBLY-OF-ISIOLO-2020-2021.pdf", "single_entity"),
            # OAG's misspelling. It was classified "other" and not registered.
            ("County-Assemby-of-Garissa-2021-2022.pdf", "single_entity"),
            # A municipality's report that names its county mid-title.
            ("Elwak-Municipality-–-County-Government-of-Mandera-2021-2022.pdf", "other"),
            ("Muhu-Secondary-School-2021-2022-Kiambu-County.pdf", "other"),
        ],
    )
    def test_kinds(self, name, kind):
        assert od.classify_document(f"https://x/{name}")[0] == kind

    def test_the_single_entity_names_its_county(self):
        kind, entity = od.classify_document("https://x/County-Assembly-of-Homa-Bay-2021-2022.pdf")
        assert (kind, entity) == ("single_entity", "Homa Bay")


class TestUrlsAndYears:
    def test_the_malformed_sitemap_entry_is_skipped_not_raised(self):
        """Real entry in wp-sitemap-posts-dlp_document-1.xml. urlsplit raised
        'Invalid IPv6 URL' and aborted the whole sitemap pass."""
        assert (
            od.normalise_oag_url(
                "http://]/wp-content/uploads/2022/02/Muranga-University-of-Technology-2019-2020.pdf#new_tab"
            )
            is None
        )

    @pytest.mark.parametrize(
        "href",
        [
            "/wp-content/uploads/2026/05/X-2024-2025-1.pdf#new_tab",
            "http://new01.oagkenya.go.ke/wp-content/uploads/2026/05/X-2024-2025-1.pdf",
            "https://oagkenya.go.ke/wp-content/uploads/2026/05/X-2024-2025-1.pdf",
        ],
    )
    def test_one_document_three_spellings(self, href):
        assert od.normalise_oag_url(href) == (
            "https://www.oagkenya.go.ke/wp-content/uploads/2026/05/X-2024-2025-1.pdf"
        )

    def test_an_off_site_link_is_not_an_oag_document(self):
        assert od.normalise_oag_url("https://example.com/a.pdf") is None

    @pytest.mark.parametrize(
        "name, fy",
        [
            ("X-2024-2025-1.pdf", "2024/2025"),
            ("GREEN-BOOK-EXECUTIVES-2024-FINAL-5.3.2025-SIGNED.pdf", None),
            ("Plan-2019-2023.pdf", None),  # not consecutive: not a fiscal year
            ("Both-2021-2022-and-2022-2023.pdf", None),  # ambiguous
        ],
    )
    def test_fiscal_year_in_name(self, name, fy):
        assert od.fiscal_year_in_name(name) == fy


# ── the new site ──────────────────────────────────────────────────────────
OURS = {r.key: r for r in our_reports()}
EXECUTIVES_2425 = OURS["033e2aa26aa7"]
EXECUTIVES_2122 = OURS["0cc278f2ac0c"]
NATIONAL_2425 = OURS["d8c72b4fbda2"]


def entry(slug, title, *, sha="0" * 64, section="County Government", category="County Executives",
          year="2024/2025", size="1.0 MB"):
    return SimpleNamespace(path=f"/audit-reports/{slug}/view", title=title, sha=sha,
                           section=section, category=category, year=year, size=size)


def ours_online(report, title, **kw):
    return entry(report.site_path.split("/")[2], title, sha=report.sha256,
                 size=f"{report.size_bytes / 1024 ** 2:.1f} MB", **kw)


def standard():
    return [
        ours_online(EXECUTIVES_2425, "AUDITOR GENERAL&#x27;S REPORT ON COUNTY GOVERNMENTS - COUNTY EXECUTIVES"),
        ours_online(EXECUTIVES_2122, "REPORT OF THE AUDITOR-GENERAL ON THE COUNTY GOVERNMENTS",
                    category="County Executives", year="2021/2022"),
        ours_online(NATIONAL_2425, "Auditor-General&#x27;s Report on National Government",
                    section="National Government", category="Ministries"),
        entry("county-executive-of-baringo", "REPORT OF THE AUDITOR-GENERAL ON COUNTY EXECUTIVE OF BARINGO"),
        entry("a-school", "REPORT OF THE AUDITOR-GENERAL ON A SCHOOL", section=None, category=None, year=None),
    ]


class NewSite:
    """The new site's sitemap, listing pages (two a page) and PDF headers."""

    def __init__(self, entries, broken=()):
        self.entries, self.broken, self.asked = entries, broken, []
        self.busy = self.most_at_once = 0
        self.lock = threading.Lock()

    def _begin(self, method, url):
        with self.lock:
            self.asked.append((method, url))
            self.busy += 1
            self.most_at_once = max(self.most_at_once, self.busy)
        time.sleep(0.002)
        with self.lock:
            self.busy -= 1
        if url in self.broken:
            raise RuntimeError("connection reset")

    def get(self, url):
        self._begin("GET", url)
        if url.endswith("/sitemap.xml"):
            locs = "".join(f"<url><loc>https://www.oagkenya.go.ke{e.path}</loc></url>" for e in self.entries)
            return httpx.Response(200, text=f"<urlset><url><loc>https://www.oagkenya.go.ke/about</loc></url>{locs}</urlset>")
        page = int(url.partition("?page=")[2] or 1)
        shown = self.entries[2 * page - 2: 2 * page]
        rows = "".join(
            f'<h3 id="report-{n}" class="x"><a href="{e.path}">{e.title}</a></h3><dl>'
            + (f"<dt>Section:</dt> <dd>{e.section}</dd>" if e.section else "")
            + (f"<dt>Category:</dt> <dd>{e.category}</dd>" if e.category else "")
            + (f"<dt>Financial year:</dt> <dd>FY {e.year}</dd>" if e.year else "")
            + f"<dt>Published:</dt> <dd>22 May 2026</dd><dt>PDF Size:</dt> <dd>{e.size}</dd></dl>"
            for n, e in enumerate(shown))
        return httpx.Response(200, text=(
            f"<main>{rows}<p>Showing <!-- -->{2 * page - 1}<!-- -->\u2013<!-- -->{2 * page - 2 + len(shown)}"
            f"<!-- --> of <!-- -->{len(self.entries)}<!-- --> reports</p></main>"))

    def head(self, url):
        self._begin("HEAD", url)
        found = next(e for e in self.entries if url.endswith(e.path))
        return httpx.Response(200, headers={"content-type": "application/pdf", "etag": f'"{found.sha}"'})


class TestNewSite:
    def test_every_report_is_found_and_ours_are_told_by_fingerprint(self):
        site = NewSite(standard())
        reading = od.read_site(site, every_fingerprint=True)
        assert reading.errors == [] and len(reading.reports) == 5
        online = reading.by_fingerprint()
        assert {k for k, r in OURS.items() if r.sha256 in online} == {
            EXECUTIVES_2425.key, EXECUTIVES_2122.key, NATIONAL_2425.key}
        assert online[EXECUTIVES_2425.sha256].url == EXECUTIVES_2425.site_url
        school = reading.reports["/audit-reports/a-school/view"]
        assert (school.section, school.fiscal_year) == (None, None)

    def test_the_same_title_with_other_bytes_is_not_our_report(self):
        entries = standard()
        entries[0].sha = "9" * 64
        found = od.discover_county_audit_documents(NewSite(entries))
        held = {h["key"]: h["url"] for h in found.site["held"]}
        assert held[EXECUTIVES_2425.key] is None
        assert [n["sha256"] for n in found.site["not_held"]] == ["9" * 64]

    def test_the_same_bytes_under_another_title_and_address_are_our_report(self):
        entries = standard()
        entries[0].path, entries[0].title = "/audit-reports/renamed-7/view", "SOMETHING ELSE"
        found = od.discover_county_audit_documents(NewSite(entries))
        held = {h["key"]: h["url"] for h in found.site["held"]}
        assert held[EXECUTIVES_2425.key] == "https://oagkenya.go.ke/audit-reports/renamed-7/view"
        assert found.documents == []

    def test_a_volume_we_do_not_hold_is_queued_with_its_year_and_kind(self):
        entries = standard() + [entry(
            "county-governments-county-assemblies-2025-2026", "REPORT ON COUNTY GOVERNMENTS: COUNTY ASSEMBLIES",
            sha="7" * 64, category="County Assemblies", year="2025/2026", size="9.0 MB")]
        found = od.discover_county_audit_documents(NewSite(entries))
        assert [(d.fiscal_year, d.kind, d.url) for d in found.volumes()] == [(
            "2025/2026", "assemblies",
            "https://oagkenya.go.ke/audit-reports/county-governments-county-assemblies-2025-2026/view")]
        assert found.listing_fiscal_years[-1] == "2025/2026"

    def test_a_one_county_report_and_a_summary_are_not_volumes(self):
        entries = standard() + [entry("s", "SUMMARY REPORT ON COUNTY GOVERNMENTS COUNTY EXECUTIVES", sha="6" * 64)]
        assert od.discover_county_audit_documents(NewSite(entries)).documents == []

    def test_the_run_records_the_volumes_we_hold_under_their_registered_address(self):
        meta = od.discover_county_audit_documents(NewSite(standard())).as_meta()
        assert meta["listing_fiscal_years"] == ["2021/2022", "2022/2023", "2023/2024", "2024/2025"]
        assert meta["volumes_by_fiscal_year"]["2021/2022"][0] == EXECUTIVES_2122.old_url
        assert all(len(v) == 2 for v in meta["volumes_by_fiscal_year"].values())

    def test_a_volume_we_hold_carries_the_facts_the_reviewed_edition_was_pinned_with(self):
        from services.audit_report_coverage import reviewed_inventory
        held = {d.url: d for d in od.discover_county_audit_documents(NewSite(standard())).held}
        reviewed = [r for reports in reviewed_inventory().values() for r in reports if r.url in held]
        assert len(held) == len(reviewed) == 8
        for r in reviewed:
            assert (held[r.url].fiscal_year, held[r.url].kind) == (r.fiscal_year, r.kind)

    def test_a_national_report_we_do_not_hold_is_named_not_read_in(self):
        from seeding.domains.audits import fetcher
        entries = standard() + [entry(
            "auditor-general-s-report-on-the-national-government", "Auditor-General&#x27;s Report on the National Government",
            sha="5" * 64, section="National Government", category="Ministries", year="2023/2024", size="20.0 MB")]
        diagnostics = {"attempted_queries": 0, "successful_queries": 0, "failures": []}
        assert fetcher.discover_national_reports(NewSite(entries), diagnostics=diagnostics) == [NATIONAL_2425.old_url]
        assert [(n["fiscal_year"], n["sha256"]) for n in diagnostics["not_held"]] == [("2023/2024", "5" * 64)]
        assert diagnostics["failures"] == [] and diagnostics["successful_queries"] == 1

    def test_never_more_than_four_requests_at_once(self):
        site = NewSite(standard() + [entry(f"r-{n}", f"REPORT {n}") for n in range(40)])
        od.read_site(site, every_fingerprint=True)
        assert 1 < site.most_at_once <= 4

    def test_the_nightly_pass_asks_only_for_fingerprints_that_could_be_ours(self):
        site = NewSite(standard())
        od.discover_county_audit_documents(site)
        assert not any("baringo" in url for method, url in site.asked if method == "HEAD")

    def test_both_steps_share_one_pass(self):
        from seeding.domains.audits import fetcher
        site = NewSite(standard())
        od.discover_county_audit_documents(site)
        before = len(site.asked)
        fetcher.discover_national_reports(site)
        assert len(site.asked) == before

    def test_www_is_tried_when_the_bare_address_fails(self):
        site = NewSite(standard(), broken={"https://oagkenya.go.ke/sitemap.xml"})
        reading = od.read_site(site)
        assert (reading.host, reading.errors) == ("https://www.oagkenya.go.ke", [])

    def test_a_web_page_answering_200_is_an_error_not_an_empty_list(self):
        """What www answered on 23 December: 200, and a page for every address."""
        class Page:
            def get(self, url):
                return httpx.Response(200, text="<html><title>Just a moment</title></html>")
            head = get
        found = od.discover_county_audit_documents(Page())
        assert found.listing_fiscal_years == [] and len(found.errors) == 2

    @pytest.mark.parametrize("broken", [
        "https://oagkenya.go.ke/audit-reports", "https://oagkenya.go.ke/audit-reports?page=2",
        EXECUTIVES_2425.site_url])
    def test_a_part_that_did_not_answer_is_an_error(self, broken):
        found = od.discover_county_audit_documents(NewSite(standard(), broken={broken}))
        assert len(found.errors) == 1 and "connection reset" in found.errors[0]

    def test_a_report_answered_as_a_web_page_has_no_fingerprint(self):
        with pytest.raises(od.SiteNotRead):
            od.fingerprint_of(httpx.Response(200, headers={"content-type": "text/html", "etag": f'"{"a" * 64}"'}))


def test_site_client_retries_a_busy_answer_then_gives_up(monkeypatch):
    from seeding.domains.audits import transport
    monkeypatch.setattr(transport.time, "sleep", lambda s: None)
    answers = [503, 503, 200, 404]
    def answer(request):
        return httpx.Response(answers.pop(0), text="ok")
    with httpx.Client(transport=httpx.MockTransport(answer)) as http:
        client = transport.OfficialSiteClient(SimpleNamespace(_client_for=lambda url: http))
        assert client.get("https://oagkenya.go.ke/sitemap.xml").text == "ok"
        with pytest.raises(httpx.HTTPStatusError):
            client.get("https://oagkenya.go.ke/gone")
        assert answers == []


def test_site_client_never_follows_a_redirect_off_the_auditor_generals_hosts():
    from seeding.domains.audits import transport
    asked = []
    def answer(request):
        asked.append(request.url.host)
        return httpx.Response(302, headers={"location": "https://elsewhere.example/x"})
    with httpx.Client(transport=httpx.MockTransport(answer)) as http:
        client = transport.OfficialSiteClient(SimpleNamespace(_client_for=lambda url: http))
        with pytest.raises(ValueError):
            client.get("https://oagkenya.go.ke/sitemap.xml")
    assert asked == ["oagkenya.go.ke"]
