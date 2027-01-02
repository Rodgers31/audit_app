"""The words of the emails to the admins. Facts in, plain sentences out. Nothing is read or sent here.

An email says only what the record says: a publisher is blamed only when its
site is marked as too slow, and "still right" is for a night whose checks passed.
"""
from __future__ import annotations

from datetime import date, datetime, timezone
from typing import Iterable, Optional, Sequence
from zoneinfo import ZoneInfo

ADMIN_PAGE = "https://www.auditgava.com/admin"

#: The sources as they are said inside a sentence. The same names as the Data page.
SOURCES = {
    "audits": "the Auditor-General’s findings", "counties_budget": "county budgets",
    "county_officials": "governors", "debt_timeline": "debt over the years",
    "economic_indicators": "prices and jobs", "fiscal_summary": "yearly budget totals",
    "imf_weo": "forecasts", "learning_hub": "the Learn pages", "national_budget": "national spending",
    "national_debt": "who Kenya owes", "national_gdp": "the size of the economy",
    "pending_bills": "unpaid bills", "population": "population", "revenue_by_source": "taxes by type",
    "stalled_projects": "stalled projects",
}
PLATFORMS = {"facebook": "Facebook", "instagram": "Instagram", "threads": "Threads", "x": "X", "tiktok": "TikTok"}


def moment(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone(timezone.utc)


def listed(names: Iterable[str]) -> str:
    """"a", "a and b", "a, b and c"."""
    names = list(names)
    return names[0] if len(names) == 1 else f"{', '.join(names[:-1])} and {names[-1]}"


def capital(words: str) -> str:
    return words[:1].upper() + words[1:]


def source_names(sources: Iterable[str]) -> str:
    return listed(SOURCES.get(source, source.replace("_", " ")) for source in sources)


def evening(night: dict, zone: ZoneInfo) -> date:
    """The day the load was due, where the reader is."""
    return moment(night["due_at"]).astimezone(zone).date()


def clock(value: datetime, zone: ZoneInfo) -> str:
    """"8 pm", "8:30 pm"."""
    there = value.astimezone(zone)
    minutes = f":{there:%M}" if there.minute else ""
    return f"{there.hour % 12 or 12}{minutes} {'am' if there.hour < 12 else 'pm'}"


def last_night(night: dict) -> str:
    """The answer, as the title of Today says it."""
    loaded, total = night["sources_loaded"], night["sources_total"]
    if night["state"] == "not_started":
        return "Last night’s load didn’t start"
    if night["state"] == "loaded":
        checks = night["checks"] and night["checks"]["state"]
        return "Everything loaded, but a check failed" if checks == "failed" else "Everything loaded last night"
    if night["state"] == "failed":
        return f"None of the {total} sources loaded last night"
    if night["state"] in ("running", "due"):
        return "Last night’s load hasn’t finished yet"
    return f"{total - loaded} of {total} sources didn’t load"


def why_not_started(night: dict) -> str:
    code = (night["reason"] or {}).get("code")
    if code == "github_billing_lock":
        return "GitHub locked the account over billing."
    if code == "github_no_start":
        return "GitHub didn’t start it."
    return "We can’t tell why."


def figures_from(nights: Sequence[dict], zone: ZoneInfo) -> Optional[str]:
    """Which night the figures on the site come from: "Wednesday’s figures"."""
    for night in nights:
        if night["sources_loaded"] and night["state"] in ("loaded", "partly"):
            there = evening(night, zone)
            old = (evening(nights[0], zone) - there).days
            return f"{there:%A}’s figures" if old < 7 else f"the figures of {there.day} {there:%B}"
    return None


def site_line(website: Optional[str], rest: Optional[str] = None) -> str:
    if website == "up":
        return f"The site is up and {rest}." if rest else "The site is up."
    if website == "down":
        return "The site didn’t open for us just now."
    return "We can’t tell right now if the site is up."


def morning_note(nights: Sequence[dict], *, website: Optional[str], posts: Optional[int], new_reports: Optional[int],
                 zone: ZoneInfo) -> dict:
    """The note at 7:00 am, good news or bad. ``nights`` is newest first, and a count that can't be told is ``None``."""
    night = nights[0]
    lines = []
    if night["state"] == "not_started":
        figures = figures_from(nights[1:], zone)
        lines.append(f"{why_not_started(night)} {site_line(website, f'showing {figures}' if figures else None)}")
    elif night["state"] == "loaded":
        checks = night["checks"] and night["checks"]["state"]
        every = "Every source that is switched on" if any(row["state"] == "switched_off" for row in night["sources"]) else "Every source"
        said = {"passed": f"{every} was read and every check passed.",
                "failed": f"{every} was read, but a check found a problem."}.get(
                    checks, f"{every} was read. We can’t tell if the checks passed.")
        fresh = "up to date" if checks == "passed" and night["pages_refreshed"] else None
        lines.append(f"{said} {site_line(website, fresh)}")
    elif night["state"] in ("running", "due"):
        lines.append(f"{night['sources_loaded']} of {night['sources_total']} sources loaded so far. {site_line(website)}")
    else:
        missed = [row["source"] for row in night["sources"] if row["state"] not in ("loaded", "switched_off")]
        if len(missed) < night["sources_total"]:
            names = capital(source_names(missed))
            lines.append(f"{names} didn’t load. The site shows the figures we already had for "
                         f"{'it' if len(missed) == 1 else 'them'}. {site_line(website)}")
        else:
            lines.append(f"The site shows the figures we already had. {site_line(website)}")
    if posts is None:
        lines.append("We can’t tell how many posts are waiting for you.")
    elif posts:
        lines.append(f"{posts} post{' is' if posts == 1 else 's are'} waiting for you.")
    else:
        lines.append("No posts are waiting for you.")
    if new_reports is None:
        lines.append("We can’t tell if a new report is waiting for you.")
    elif new_reports:
        lines.append("1 new report is waiting for you. Readers don’t see it yet." if new_reports == 1
                     else f"{new_reports} new reports are waiting for you. Readers don’t see them yet.")
    return {"subject": last_night(night), "lines": lines}


# ── One email for one thing that happened ────────────────────────────────────

def load_not_started(night: dict, nights: Sequence[dict], *, website: Optional[str], zone: ZoneInfo) -> dict:
    figures = figures_from(nights, zone)
    lines = [f"It was due at {clock(moment(night['due_at']), zone)} on {evening(night, zone):%A}. {why_not_started(night)}",
             site_line(website, f"showing {figures}" if figures else None)]
    return {"subject": "The night’s load didn’t start", "lines": lines}


def site_down(website: dict, now: datetime, zone: ZoneInfo) -> dict:
    down = [row["address"] for row in website["addresses"] if row["state"] == "down"]
    return {"subject": "The site is down",
            "lines": [f"{listed(down)} didn’t open when we tried twice, five minutes apart. "
                      f"The second try was at {clock(now, zone)}.", "We’ll write once more when it is back."]}


def site_back(now: datetime, zone: ZoneInfo) -> dict:
    return {"subject": "The site is back", "lines": [f"Both addresses opened at {clock(now, zone)}."]}


def three_nights(sources: Sequence[str]) -> dict:
    one = len(sources) == 1
    return {"subject": f"{capital(source_names(sources))} missed three nights in a row" if one
            else f"{len(sources)} sources missed three nights in a row",
            "lines": [*([] if one else [f"{capital(source_names(sources))}."]),
                      f"The site shows the figures we already had for {'it' if one else 'them'}."]}


def post_not_out(title: str, failed: Sequence[str], unsure: Sequence[str]) -> dict:
    lines = []
    if failed:
        lines.append(f"“{title}” didn’t go out on {listed(PLATFORMS.get(p, p) for p in failed)}.")
    if unsure:
        places = listed(PLATFORMS.get(p, p) for p in unsure)
        lines.append(f"We can’t tell if “{title}” went out on {places}. Look there before you try again.")
    return {"subject": "A post didn’t go out" if failed else "We can’t tell if a post went out", "lines": lines}


def mistake_reported(pages: Sequence[str]) -> dict:
    """``pages`` are our own names for the pages, one for each report."""
    one = len(pages) == 1
    return {"subject": "A reader reported a mistake" if one else f"Readers reported {len(pages)} mistakes",
            "lines": [f"{'It is' if one else 'They are'} about {listed(dict.fromkeys(pages))}.",
                      "Nothing goes on the site or to the reader until you have read it."]}


def post_waiting(titles: Sequence[str]) -> dict:
    one = len(titles) == 1
    return {"subject": "A post has waited a week" if one else f"{len(titles)} posts have waited a week",
            "lines": [*(f"“{title}”" for title in titles[:10]),
                      *([f"And {len(titles) - 10} more."] if len(titles) > 10 else []),
                      f"{'It is' if one else 'They are'} waiting for your check."]}


def body(note: dict) -> str:
    return "\n\n".join([*note["lines"], f"Open the admin: {ADMIN_PAGE}"]) + "\n"
