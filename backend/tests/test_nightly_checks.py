"""The nightly checks runner, and the report-link check."""
import json
import sys
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
import yaml

from seeding import nightly_checks as nc
from seeding.nightly_checks import check_report_links as check
from seeding.oag_discovery import SiteReading, SiteReport
from services.audit_report_links import NOT_ONLINE, reports


class Session:
    def __init__(self):
        self.rolled_back = self.closed = 0

    def get_bind(self):
        return SimpleNamespace(dialect=SimpleNamespace(name="sqlite"))

    def rollback(self):
        self.rolled_back += 1

    def close(self):
        self.closed += 1


def run(tmp_path, **modules):
    for name in modules:
        (tmp_path / f"check_{name}.py").write_text("")
    sessions = []

    def session():
        sessions.append(Session())
        return sessions[-1]

    outcomes = nc.run_checks(session, folder=tmp_path, load=lambda n: modules[n.removeprefix("check_")])
    assert all(s.rolled_back and s.closed for s in sessions)
    return {o.check: o for o in outcomes}


def module(problems=(), name="A thing is true."):
    return SimpleNamespace(NAME=name, run=lambda session: list(problems))


def test_checks_are_found_by_file_name(tmp_path):
    (tmp_path / "helper.py").write_text("")
    found = run(tmp_path, b=module(), a=module(["The link is dead."]))
    assert list(found) == ["check_a", "check_b"]
    assert found["check_a"].problems == ["The link is dead."] and found["check_b"].problems == []


def test_a_check_that_crashes_is_a_problem_and_the_rest_still_run(tmp_path):
    def crash(session):
        raise RuntimeError("postgresql://user:secret@host/db")
    found = run(tmp_path, a=SimpleNamespace(NAME="A.", run=crash), b=module(["Second."]))
    assert found["check_a"].problems == ["The check stopped with RuntimeError before it finished."]
    assert found["check_b"].problems == ["Second."]
    assert "secret" not in nc.report(list(found.values()))


@pytest.mark.parametrize("broken", [
    SimpleNamespace(run=lambda s: []), SimpleNamespace(NAME="A."),
    SimpleNamespace(NAME="A.", run=lambda s: None), SimpleNamespace(NAME="A.", run=lambda s: [""]),
    SimpleNamespace(NAME="A.", run=lambda s: s.commit())])
def test_a_check_that_is_not_a_real_check_never_passes(tmp_path, broken):
    assert run(tmp_path, a=broken)["check_a"].problems


def test_the_command_goes_red_and_hands_its_problems_to_the_last_job(monkeypatch, tmp_path, capsys):
    out = tmp_path / "out"
    monkeypatch.setenv("GITHUB_OUTPUT", str(out))
    monkeypatch.setitem(sys.modules, "database", SimpleNamespace(SessionLocal=None))
    monkeypatch.setattr(nc, "run_checks", lambda _: [nc.Outcome("check_a", "Links open.", ["One is\ndead."])])
    assert nc.main() == 1
    assert handed_over(out) == {"problems": ["Links open. One is\ndead."], "gaps": []}
    assert "[FAIL] Links open." in capsys.readouterr().out
    monkeypatch.setattr(nc, "run_checks", lambda _: [])
    assert nc.main() == 1  # finding no check isn't passing


def handed_over(out):
    lines = dict(line.split("=", 1) for line in out.read_text().splitlines())
    out.write_text("")
    return {key: json.loads(value) for key, value in lines.items()}


def test_an_outside_site_that_did_not_serve_us_is_listed_and_the_night_stays_green(monkeypatch, tmp_path, capsys):
    out = tmp_path / "out"
    monkeypatch.setenv("GITHUB_OUTPUT", str(out))
    monkeypatch.setitem(sys.modules, "database", SimpleNamespace(SessionLocal=None))
    (tmp_path / "checks").mkdir()
    lines = [nc.Gap("Treasury did not serve us.")]
    found = run(tmp_path / "checks", a=module(lines, "Newest."))["check_a"]
    assert (found.problems, found.gaps) == ([], ["Treasury did not serve us."])
    monkeypatch.setattr(nc, "run_checks", lambda _: [found])
    assert nc.main() == 0
    assert handed_over(out) == {"problems": [], "gaps": ["Newest. Treasury did not serve us."]}
    assert "[GAP] Newest." in capsys.readouterr().out
    # A gap never hides a problem found beside it.
    found.problems.append("One is dead.")
    assert nc.main() == 1 and handed_over(out)["problems"] == ["Newest. One is dead."]


# ── every report link opens and is still the same file ───────────────────
@pytest.fixture
def site(monkeypatch):
    fingerprints = {r.site_url: r.sha256 for r in reports() if r.site_url}
    reading = SiteReading(host="https://oagkenya.go.ke")

    def head(url):
        if url not in fingerprints:
            raise httpx.HTTPStatusError("", request=httpx.Request("HEAD", url), response=httpx.Response(404))
        return httpx.Response(200, headers={"content-type": "application/pdf", "etag": f'"{fingerprints[url]}"'})

    monkeypatch.setattr(check, "read_site", lambda client: reading)
    return SimpleNamespace(head=head, fingerprints=fingerprints, reading=reading,
                           page=lambda url: check.escape(NOT_ONLINE))


def problems(site, cited=()):
    return check.problems_with_links(list(cited), site, statement_page=site.page)


def test_links_that_open_the_file_we_read_are_no_problem(site):
    assert problems(site, [(reports()[0].old_url, "T", 5)]) == []


def test_a_changed_file_a_dead_link_and_a_silent_page_are_each_named(site):
    online = [r for r in reports() if r.site_url]
    site.fingerprints[online[0].site_url] = "0" * 64
    del site.fingerprints[online[1].site_url]
    site.page = lambda url: "<html>hello</html>"
    found = problems(site)
    assert f"{online[0].title}: the publisher's link now opens a different file." in found
    assert f"{online[1].title}: the link doesn't open: it answers 404." in found
    assert sum("our page doesn't say" in p for p in found) == 8


@pytest.mark.parametrize("code,gap", [(502, True), (403, True), (404, False)])
def test_only_a_site_that_did_not_serve_us_makes_a_link_a_gap(site, code, gap):
    def head(url):
        raise httpx.HTTPStatusError("", request=httpx.Request("HEAD", url), response=httpx.Response(code))
    site.head = head
    found = problems(site)
    assert found and all(isinstance(line, nc.Gap) is gap for line in found)


def test_a_report_list_that_did_not_come_is_a_gap_and_one_we_could_not_read_is_not(site):
    site.reading.errors[:] = ["reports page 1: ReadTimeout", "reports page 2: the page shows no report"]
    site.reading.unavailable_errors[:] = ["reports page 1: ReadTimeout"]
    assert [isinstance(line, nc.Gap) for line in problems(site)] == [True, False]


def test_our_own_page_failing_is_never_called_the_publishers_gap(site):
    def page(url):
        raise httpx.HTTPStatusError("", request=httpx.Request("GET", url), response=httpx.Response(502))
    site.page = page
    found = problems(site)
    assert found and not any(isinstance(line, nc.Gap) for line in found)


def test_a_report_that_comes_back_online_is_reported(site):
    gone = next(r for r in reports() if not r.site_url)
    site.reading.reports["/audit-reports/back/view"] = SiteReport("/audit-reports/back/view", sha256=gone.sha256)
    assert len(problems(site)) == 1 and "is on the Auditor-General's site again" in problems(site)[0]


def test_findings_from_a_report_we_cannot_open_are_reported(site):
    assert problems(site, [("https://www.oagkenya.go.ke/wp-content/uploads/x.pdf", "Unknown", 7)]) == [
        "7 finding(s) cite \"Unknown\", which isn't on our list of reports, so we can't say where it opens."]


# ── the workflow ─────────────────────────────────────────────────────────
def test_a_problem_makes_the_run_red_without_holding_back_the_pages():
    jobs = yaml.safe_load((Path(__file__).parents[2] / ".github/workflows/seed.yml").read_text())["jobs"]
    step = next(s for s in jobs["validate"]["steps"] if s.get("id") == "nightly_checks")
    assert step["continue-on-error"] is True and "python -m seeding.nightly_checks" in step["run"]
    assert jobs["validate"]["outputs"]["nightly_checks"] == "${{ steps.nightly_checks.outcome }}"
    last_job = next(j for j in jobs.values() if any(
        "needs.validate.outputs.nightly_checks" in str(s.get("if")) for s in j["steps"]))
    last = last_job["steps"][-1]
    assert "validate" in last_job["needs"] and last["run"].rstrip().endswith("exit 1")
    assert last["if"] == "always() && needs.validate.outputs.nightly_checks == 'failure'"


def test_the_last_job_lists_the_gaps():
    jobs = yaml.safe_load((Path(__file__).parents[2] / ".github/workflows/seed.yml").read_text())["jobs"]
    assert jobs["validate"]["outputs"]["nightly_gaps"] == "${{ steps.nightly_checks.outputs.gaps }}"
    step = next(s for s in jobs["notify"]["steps"] if "NIGHTLY_GAPS" in s.get("env", {}))
    assert "exit 1" not in step["run"] and "GITHUB_STEP_SUMMARY" in step["run"]
