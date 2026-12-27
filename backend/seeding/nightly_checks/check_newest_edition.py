"""Have the publishers released anything newer than the reports our debt and budget figures come from?

The edition in use is read from ``data/reference/debt_records.json``, so
updating that file is what clears a warning. A list we can't read is reported,
because silence would look like being up to date: as a gap when the publisher's
site did not serve us, and as a problem when its page opened and named no edition. The IMF's risk rating isn't checked
here because imf.org refuses automated visits; ``services/imf_dsa.py`` dates it.
"""
from __future__ import annotations

import html
import json
import logging
import re
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import unquote

from seeding.cbk_catalogue import discover_cbk_bulletin
from seeding.nightly_checks import Gap
from seeding.publisher_outage import no_answer
from services.fiscal_records import records

logger = logging.getLogger("seeding.nightly_checks.newest_edition")

NAME = "The newest edition is in use."

_MONTHS = ("january", "february", "march", "april", "may", "june", "july", "august", "september", "october",
           "november", "december")
_MONTH = re.compile(rf"({'|'.join(_MONTHS)})\W{{0,3}}(20\d\d)", re.I)
_TREASURY = "https://www.treasury.go.ke/"


def month_key(text: str):
    match = _MONTH.search(text)
    return (int(match[2]), _MONTHS.index(match[1].lower()) + 1) if match else None


def _year_key(pattern: str):
    compiled = re.compile(pattern, re.I)

    def key(text: str):
        match = None if re.search("draft", text, re.I) else compiled.search(text)
        return (int(match[1]),) if match else None
    return key


def _month_name(key) -> str:
    return f"{_MONTHS[key[1] - 1].title()} {key[0]}"


def _budget_year(key) -> str:
    return f"{key[0]}/{(key[0] + 1) % 100:02d}"


def _plain_year(key) -> str:
    return str(key[0])


#: What it is, the document in use, the publisher's list, how to date a file name, how to say the date.
_LISTS = (
    ("Treasury's debt bulletin", "bulletin_sep26", _TREASURY + "monthly-bulletins", month_key, _month_name),
    ("Treasury's annual debt report", "apdr2526", _TREASURY + "annual-debt-management-reports-0",
     _year_key(r"annual\W*public\W*debt\W*(?:management\W*)?report\W*(20\d\d)"), _budget_year),
    ("Treasury's budget review", "brop2026", _TREASURY + "budget-review-and-outlook-paper",
     _year_key(r"(20\d\d)\W*budget\W*review\W*and\W*outlook"), _plain_year),
    ("Treasury's budget summary", "budget_summary_2627", _TREASURY + "budget-summary-revenue-expenditure",
     _year_key(r"budget\W*summary\W*for\W*the\W*fy\W*(20\d\d)"), _budget_year),
)
_KNBS_LIST = "https://www.knbs.or.ke/reports_category/cpi-and-inflation-rates/"
_POPULATION = "https://api.worldbank.org/v2/country/KEN/indicator/SP.POP.TOTL?format=json&per_page=5"


def _read(url: str) -> str:
    from seeding.tls_chain import verified_client

    with verified_client(url, timeout=20, headers={"User-Agent": "AuditGava source verification"}) as client:
        response = client.get(url)
        response.raise_for_status()
        return response.text


def _file_names(page: str) -> list[str]:
    return [unquote(html.unescape(link)).rsplit("/", 1)[-1] for link in re.findall(r'href="([^"]+\.pdf)"', page, re.I)]


def _newest(names, key):
    return max((found for found in map(key, names) if found), default=None)


def _in_use(document: str) -> str:
    return unquote(records()["documents"][document]["url"]).rsplit("/", 1)[-1]


def _central_bank_newest():
    return month_key(unquote(discover_cbk_bulletin()))


def _knbs_newest():
    text = html.unescape(re.sub(r"<[^>]+>", " ", _read(_KNBS_LIST)))
    return max((month_key(m[0]) for m in _MONTH.finditer(text)), default=None)


def _population_newest():
    rows = json.loads(_read(_POPULATION))[1]
    return max(((int(row["date"]),) for row in rows if row["value"]), default=None)


def _checks():
    for label, document, url, key, say in _LISTS:
        yield label, key(_in_use(document)), (lambda url=url, key=key: _newest(_file_names(_read(url)), key)), say
    yield ("The Central Bank's bulletin", month_key(_in_use("cbk_bulletin_jun26")),
           _central_bank_newest, _month_name)
    yield ("The Bureau of Statistics' price report", month_key(_in_use("knbs_cpi_nov26")), _knbs_newest, _month_name)
    yield ("The World Bank's population count", (records()["population"]["year"],), _population_newest, _plain_year)


def _find(find):
    """The newest edition listed, and what kind of silence there was instead."""
    try:
        return find(), None
    except Exception as exc:
        # The class only: a transport error can carry an address.
        logger.warning("a publisher's list was not read (%s)", type(exc).__name__)
        return None, no_answer(exc)


def run(session) -> list[str]:
    problems, checks = [], list(_checks())
    # Read side by side, except the Central Bank's: its time limit only works on the main thread.
    with ThreadPoolExecutor(max_workers=4) as pool:
        waiting = [None if find is _central_bank_newest else pool.submit(_find, find) for _, _, find, _ in checks]
        central_bank = _find(_central_bank_newest)
        newest_editions = [central_bank if job is None else job.result() for job in waiting]
    for (label, used, _, say), (newest, silence) in zip(checks, newest_editions):
        if silence:
            problems.append(Gap(f"{label}: the publisher's site did not serve us its list ({silence}), so we can't tell "
                                f"if {say(used)} is still the newest."))
            continue
        if newest is None:
            problems.append(f"{label}: we couldn't read the publisher's list, so we can't tell if {say(used)} is still the newest.")
            continue
        logger.info("%s: newest %s, in use %s", label, say(newest), say(used))
        if newest > used:
            problems.append(f"{label} for {say(newest)} is out. The site still uses {say(used)}.")
    return problems
