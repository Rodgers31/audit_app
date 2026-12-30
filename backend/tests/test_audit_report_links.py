"""Every finding opens its report at the right page, or says it isn't online."""
import hashlib

import pytest

from services import audit_report_links as links
from services.audit_citations import report_page_url

R = {r.key: r for r in links.reports()}
ONLINE = [r for r in R.values() if r.site_url]
GONE = [r for r in R.values() if not r.site_url]


def test_the_list_holds_our_eleven_volumes_and_three_are_online():
    assert (len(R), len(ONLINE)) == (11, 3)


@pytest.mark.parametrize("report", ONLINE, ids=lambda r: r.key)
def test_an_online_report_opens_at_the_findings_page(report):
    assert report_page_url(report.old_url, 31) == f"{report.site_url}#page=31"
    assert links.finding_report(report.old_url, 31)["url"] == f"{report.site_url}#page=31"


@pytest.mark.parametrize("report", GONE, ids=lambda r: r.key)
def test_a_report_that_is_not_online_says_so(report):
    opened = report_page_url(report.old_url, 31)
    assert opened == f"https://www.auditgava.com/api/v1/audit-reports/{report.key}/open?page=31#page=31"
    told = links.finding_report(report.old_url, 31)
    assert (told["url"], told["url_absent_reason"]) == (None, links.NOT_ONLINE)
    assert told["page"] == 31


def test_the_same_address_twice_gives_the_same_link():
    for report in R.values():
        once = report_page_url(report.old_url, 31)
        assert report_page_url(once, 31) == once and report_page_url(once, None) == once


def test_a_page_outside_the_report_is_dropped_not_guessed():
    report = ONLINE[0]
    assert links.open_url(report, report.pages + 1) == report.site_url
    assert links.finding_report(report.old_url, 0)["page"] is None


def test_other_publishers_links_are_untouched():
    assert report_page_url("https://cob.go.ke/a.pdf", 4) == "https://cob.go.ke/a.pdf#page=4"
    assert links.finding_report("https://cob.go.ke/a.pdf", 4) is None


def test_the_open_address_redirects_or_explains(client):
    online, gone = ONLINE[0], GONE[0]
    answer = client.get(f"/api/v1/audit-reports/{online.key}/open?page=5", follow_redirects=False)
    assert (answer.status_code, answer.headers["location"]) == (302, f"{online.site_url}#page=5")
    page = client.get(f"/api/v1/audit-reports/{gone.key}/open?page=5")
    assert page.status_code == 200 and page.headers["content-type"].startswith("text/html")
    assert "This report isn't online" in page.text and "page 5 of the PDF" in page.text
    assert client.get("/api/v1/audit-reports/000000000000/open").status_code == 404


def test_the_list_answers_and_offers_no_copy_while_the_setting_is_off(client, monkeypatch):
    monkeypatch.delenv(links.COPIES_SETTING, raising=False)
    listed = client.get("/api/v1/audit-reports").json()
    assert len(listed["reports"]) == 11
    assert all(r["copy_url"] is None for r in listed["reports"])
    for tail in ("copy", "copy.pdf", "copy/pages/1.png"):
        assert client.get(f"/api/v1/audit-reports/{GONE[0].key}/{tail}").status_code == 404


def one_page_pdf() -> bytes:
    import io
    import pypdfium2 as pdfium

    pdf = pdfium.PdfDocument.new()
    pdf.new_page(200, 300)
    out = io.BytesIO()
    pdf.save(out)
    return out.getvalue()


def test_a_switched_on_copy_is_marked_ours_and_shows_a_picture(client, monkeypatch):
    import routers.audit_reports as router

    body = one_page_pdf()
    report = links.AuditReport(sha256=hashlib.sha256(body).hexdigest(), title="A volume", year="2024/25",
                               scope="county", kind="assemblies", pages=1, size_bytes=len(body),
                               old_url="https://www.oagkenya.go.ke/wp-content/uploads/a.pdf", site_path=None)
    monkeypatch.setattr(links, "reports", lambda: (report,))
    monkeypatch.setenv(links.COPIES_SETTING, "true")
    monkeypatch.setattr(router, "_held_bytes", lambda sha256: body)
    base = f"/api/v1/audit-reports/{report.key}"
    page = client.get(f"{base}/copy?page=1").text
    assert "This is AuditGava's copy." in page and f"{base}/copy/pages/1.png" in page
    assert client.get(f"{base}/copy.pdf").content == body
    picture = client.get(f"{base}/copy/pages/1.png")
    assert picture.headers["content-type"] == "image/png" and picture.content.startswith(b"\x89PNG")
    assert client.get(f"{base}/copy/pages/2.png").status_code == 404
    assert links.finding_report(report.old_url, 1)["copy_url"].endswith(f"{base}/copy?page=1")
