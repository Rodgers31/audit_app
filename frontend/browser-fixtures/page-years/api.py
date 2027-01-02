"""Two made-up servers for the public pages. Nothing here reads production or the internet.

    python api.py today 8053      what our server answers now
    python api.py next 8054       the same, a year on: 2026/27 in full for counties and
                                  ministries, a 2027/28 plan and its first six months,
                                  and an audit for 2025/26
    python api.py old 8055        today, from a server that doesn't send `years`

The budget, debt and verdict answers come from the real routes, which read the
reviewed files. Findings need a database, so they are made up here. "Next" is
today's answers moved on by a year, and is not built from the files: it holds
whatever the server does inside.

Every request is counted: `GET /__asked` lists them in order and `DELETE /__asked`
starts again.
"""
import asyncio
import json
import os
import re
import shutil
import sys
from pathlib import Path
from urllib.parse import parse_qs, urlencode

FRONTEND = Path(__file__).resolve().parents[2]
# Seconds each answer is held back, to show which requests wait for others.
# Read now: the next import clears the settings.
DELAY = float(os.environ.get("PAGE_YEARS_DELAY", 0))
sys.path.insert(0, str(FRONTEND.parent / "backend/tests"))
import legacy_browser_fixture_api as fixture  # noqa: E402  (isolates the settings first)
import httpx  # noqa: E402
import uvicorn  # noqa: E402
from fastapi import FastAPI, Request  # noqa: E402
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402
from fastapi.responses import JSONResponse, Response  # noqa: E402

MODE, PORT = sys.argv[1], int(sys.argv[2])
assert MODE in ("today", "next", "old")
RECORDS = FRONTEND / "__tests__/fixtures/records"
WORDS = [f for found in json.loads((RECORDS / "s7-newest-findings.json").read_text()).values() for f in found]
LEVELS = ("serious", "warning", "note")
FIRST, NEWEST = 2020, 2024
LEFT_OUT = "The report says this in one place only, and we couldn’t check it, so we don’t show it."
NOW = NEWEST + (MODE == "next")
V1 = "/api/v1"

real = httpx.AsyncClient(transport=httpx.ASGITransport(app=fixture.main.app), base_url="http://fixture", timeout=30)
app = FastAPI()
asked = []


def label(start):
    return f"{start}/{(start + 1) % 100:02d}"


def a_year_on(value):
    """Every year from 2020 on, one later. The address of a report stays, as it has to open."""
    if isinstance(value, dict):
        return {k: v if k in ("url", "link", "sha256", "people_counted_in") else a_year_on(v) for k, v in value.items()}
    if isinstance(value, list):
        return [a_year_on(item) for item in value]
    if isinstance(value, str):
        pair = re.sub(r"\b(20[2-4]\d)([-/])(\d\d)\b(?!-\d)", lambda m: f"{int(m[1]) + 1}{m[2]}{int(m[3]) + 1:02d}"
                      if int(m[3]) == (int(m[1]) + 1) % 100 else m[0], value)
        if pair != value:
            value = pair
        else:
            value = re.sub(r"\b(20[2-4]\d)\b", lambda m: str(int(m[1]) + 1), value)
        return value
    return value


def six_months(value):
    """The first three months, as the first six."""
    text = json.dumps(value)
    for old, new in (("first-3-months", "first-6-months"), ("first 3 months", "first 6 months"), ("these three months", "these six months"),
                     ("-09-30", "-12-31"), ("Three months", "Six months")):
        text = text.replace(old, new)
    return json.loads(text)


def tally(place, start):
    size = sum(map(ord, place))
    serious = (size + start) % 4 if size % 3 == 0 else 0
    found = {"serious": serious, "warning": 6 + (size * 7 + start * 5) % 23, "note": 1 + (size + start) % 5}
    return {**found, "total": sum(found.values())}


def add(rows):
    return {name: sum(row[name] for row in rows) for name in (*LEVELS, "total")}


def counts(query, places):
    wanted = [place for place in places if query.get("county") in (None, place["key"])]
    # The older audits are the same whichever year we are in.
    starts = [s for s in range(NOW, FIRST - 1, -1) if query.get("year") in (None, label(s))]
    rows = [{"key": p["key"], "name": p["name"], "years": [{"year": label(s), **tally(p["key"], s)} for s in starts]} for p in wanted]
    return {"scope": "county", "county": query.get("county"), "group": None, "year": query.get("year"), "counts": add([y for r in rows for y in r["years"]]),
            "years": [{"year": label(s), **add([tally(p["key"], s) for p in wanted])} for s in starts],
            "places": [{**r, "counts": add(r["years"])} for r in rows], "absent_reason": None}


def finding(place, start, level, i):
    like = WORDS[(sum(map(ord, place)) + i * 3 + LEVELS.index(level)) % len(WORDS)]
    return {**like, "key": f"oag:{start}{place[:4]}{level[0]}:p{100 + i}:{i}", "level": level, "year": label(start), "county": place,
            "office": "County Executive" if i % 3 else "County Assembly", "amount": like["amount"] and {**like["amount"], "kes": like["amount"]["kes"] + start}}


def findings(query, places):
    page, limit = int(query.get("page", 1)), int(query.get("limit", 20))
    starts = [s for s in range(NOW, FIRST - 1, -1) if query.get("year") in (None, label(s))]
    held = [p["key"] for p in places if query.get("county") in (None, p["key"])]
    every = [finding(p, s, lv, i) for lv in LEVELS for s in starts for p in held for i in range(tally(p, s)[lv]) if query.get("level") in (None, lv)]
    if query.get("office"):
        every = [f for f in every if ("Executive" in f["office"]) == (query["office"] == "executive")]
    if query.get("sort") == "amount":
        every.sort(key=lambda f: -((f["amount"] or {}).get("kes") or 0))
    by = {lv: sum(f["level"] == lv for f in every) for lv in LEVELS}
    return {"scope": "county", "county": query.get("county"), "group": None, "office": query.get("office"), "year": query.get("year"), "level": query.get("level"),
            "q": None, "sort": query.get("sort", "level"), "page": page, "limit": limit, "total": len(every), "pages": -(-len(every) // limit),
            "counts": {**by, "total": len(every)}, "findings": every[(page - 1) * limit:page * limit], "absent_reason": None}


async def get(path, **query):
    answer = await real.get(V1 + path, params=query)
    return answer.status_code, answer.json()


async def next_year(path, query):
    """The answers that change when the new reports are out. None for all the others."""
    if path == "/budget-records/periods":
        _, now = await get(path)
        for kind in ("counties", "national"):
            full = [p for p in now[kind] if p["is_full_year"]]
            now[kind] = [a_year_on(full[0]), *full, *(six_months(a_year_on(p)) for p in now[kind] if not p["is_full_year"])]
        for period in now["counties"] + now["national"]:
            if not period["is_full_year"]:
                period["published_on"] = None
        now["default_county_year"] = now["counties"][0]["year"]
        now["years"] = {"county_spending": "2026-27", "national_spending": "2026-27", "plan": "2027-28", "county_audit": "2025/26", "national_audit": "2025/26"}
        return 200, now
    if path.startswith("/budget-records/"):
        year, part = query.get("year", "").replace("/", "-"), query.get("part")
        if (year, part) == ("2027-28", "first-6-months"):
            status, body = await get(path, year="2026-27", part="first-3-months")
            body = six_months(a_year_on(body))
            if "budget_stages" in body:  # The owner didn't say these two are right.
                body["budget_stages"] = {"stages": [], "change_kes": None, "quotes": [], "source": None, "absent_reason": LEFT_OUT}
                body["unpaid_bills"] = {**dict.fromkeys(body["unpaid_bills"]), "absent_reason": LEFT_OUT}
            return status, body
        if (year, part) == ("2026-27", None):
            status, body = await get(path, year="2025-26")
            return status, a_year_on(body)
        return None
    if path == "/fiscal/years":
        _, now = await get(path)
        for part in ("years", "raised_and_borrowed"):
            # The plan is a result, the early result is a final one, and so on down.
            oldest = min(now[part], key=lambda row: row["year"])
            now[part] = sorted([oldest, *a_year_on(now[part])], key=lambda row: row["year"], reverse=part == "years")
        return 200, now
    if re.fullmatch(r"/fiscal/years/20\d\d-\d\d", path):
        start = int(path[-7:-3])
        status, body = await get(f"/fiscal/years/{start - 1}-{start % 100:02d}")
        return (status, a_year_on(body)) if status == 200 else None
    if path == "/audit-records/verdicts":
        year = query.get("year")
        _, now = await get(path, **{**query, **({"year": label(NEWEST)} if year == label(NOW) else {})})
        newest = next(y for y in now["years"] if y["year"] == label(NEWEST))
        if year == label(NEWEST):
            return 200, now
        now["years"] = [a_year_on(newest), *(now["years"] if not year else [])]
        for place in now.get("places", []):
            own = [v for v in place["verdicts"] if v["year"] == label(NEWEST)]
            place["verdicts"] = [*a_year_on(own), *(place["verdicts"] if not year else [])]
        if "accounts" in now:
            now["year"], now["accounts"] = label(NOW), a_year_on(now["accounts"])
        return 200, now
    if path == "/audit-reports":
        _, now = await get(path)
        newest = [r for r in now["reports"] if r["year"] == label(NEWEST)]
        now["reports"] = [*({**a_year_on(r), "key": f"next{r['key']}"[:12]} for r in newest), *now["reports"]]
        return 200, now
    if path == "/audit-records/ministries" or path.startswith("/audit-records/ministries/"):
        status, body = await get(path, **query)
        if status == 200:
            held = body.get("years_held")
            body = a_year_on(body)
            if held:
                body["years_held"] = [label(NOW), *held]
        return status, body
    return None


@app.get("/__asked")
def list_asked():
    return asked


@app.delete("/__asked")
def start_again():
    asked.clear()
    return []


@app.middleware("http")
async def answer(request: Request, call_next):
    if request.url.path.startswith("/__asked"):
        return await call_next(request)
    path, query = request.url.path.removeprefix(V1), {k: v[0] for k, v in parse_qs(request.url.query).items()}
    if DELAY:
        await asyncio.sleep(DELAY)
    if request.method == "GET":
        asked.append(path + (f"?{urlencode(sorted(query.items()))}" if query else ""))
        made_up = None
        if path in ("/audit-records/counts", "/audit-records/findings") and query.get("scope", "county") == "county":
            _, said = await get("/audit-records/verdicts", scope="county")
            made_up = 200, (counts if path.endswith("counts") else findings)(query, said["places"])
        elif MODE == "next":
            made_up = await next_year(path, query)
        elif MODE == "old" and path == "/budget-records/periods":
            status, body = await get(path)
            body.pop("years", None)
            made_up = status, body
        if made_up:
            return JSONResponse(made_up[1], status_code=made_up[0])
    passed = await real.request(request.method, request.url.path, params=request.url.query, content=await request.body(),
                                headers={k: v for k, v in request.headers.items() if k.lower() not in ("host", "content-length", "accept-encoding")})
    return Response(passed.content, passed.status_code, media_type=passed.headers.get("content-type"))


app.add_middleware(CORSMiddleware, allow_origin_regex=r"http://127\.0\.0\.1:\d+", allow_methods=["*"], allow_headers=["*"])

if __name__ == "__main__":
    try:
        uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning")
    finally:
        shutil.rmtree(fixture.ROOT, ignore_errors=True)
