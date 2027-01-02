import type { Night, NightSource, SourceState } from '../../components/admin/kit/types';

/**
 * Made-up answers for the Data pages. The nights are the real ones of 18 to 31
 * December 2026, as the server answered them, so the pages can be held beside
 * their drawings. No real page reads this file.
 */
const STATES: Record<string, SourceState> = { K: 'loaded', N: 'no_answer', F: 'failed', C: 'cut_off', X: 'not_started' };
const REASONS = [
  {
    "code": "took_too_long",
    "text": "It took too long. We stopped after 10 minutes."
  },
  {
    "code": "time_used_up",
    "text": "The earlier sources used up the time. This one was cut off."
  },
  {
    "code": "publisher_asked_human",
    "text": "Their site asked us to prove we are human, so we left."
  },
  {
    "code": "publisher_down",
    "text": "Their site was down."
  },
  {
    "code": "no_report_listed",
    "text": "We found no county report on their page."
  },
  {
    "code": "no_report_listed",
    "text": "We found no report on their page."
  },
  {
    "code": "figures_not_matched",
    "text": "The new figures didn’t match a checked report, so we kept the old ones."
  },
  {
    "code": "download_unfinished",
    "text": "Their report didn’t finish downloading."
  },
  {
    "code": "unknown",
    "text": "It failed, and we don’t know why."
  },
  {
    "code": "publisher_too_slow",
    "text": "Their site was too slow."
  },
  {
    "code": "time_used_up",
    "text": "The earlier sources used up the time. This one never began."
  }
];
/** Each read: source, what came of it, seconds after the load was due, seconds it took, its record, its minutes, and why. */
const NIGHTS: { night: string; due: string; state: Night['state']; end: string | null; checks: Night['checks']; refreshed: boolean | null; record: string | null; reason: Night['reason']; reads: string[] }[] = [
  { night: '2027-01-01', due: '2027-01-01T02:00:00Z', state: 'not_started', end: null, checks: {"state": "not_run", "total": null}, refreshed: false, record: "https://github.com/Rodgers31/audit_app/actions/runs/53116392237", reason: {"code": "github_billing_lock", "text": "GitHub has locked the account over a billing problem."}, reads: [
  ] },
  { night: '2026-12-31', due: '2026-12-31T02:00:00Z', state: 'loaded', end: "2026-12-31T02:51:49Z", checks: {"state": "passed", "total": 11}, refreshed: true, record: "https://github.com/Rodgers31/audit_app/actions/runs/52883337118", reason: null, reads: [
    'revenue_by_source K 577 106 4711 1.8',
    'pending_bills K 687 418 4712 7.0',
    'national_budget K 1111 109 4713 1.8',
    'audits K 1224 227 4714 3.8',
    'counties_budget K 1456 263 4715 4.4',
    'imf_weo K 1725 10 4716 0.2',
    'learning_hub K 1740 2 4717 0.0',
    'national_debt K 1747 100 4718 1.7',
    'national_gdp K 1852 36 4719 0.6',
    'population K 1893 38 4720 0.6',
    'stalled_projects K 1936 199 4721 3.3',
    'county_officials K 2141 29 4722 0.5',
    'debt_timeline K 2175 101 4723 1.7',
    'economic_indicators K 2281 66 4724 1.1',
    'fiscal_summary K 2352 445 4725 7.4',
  ] },
  { night: '2026-12-30', due: '2026-12-30T02:00:00Z', state: 'partly', end: "2026-12-31T02:51:49Z", checks: {"state": "failed", "total": 11}, refreshed: false, record: "https://github.com/Rodgers31/audit_app/actions/runs/52659628741", reason: null, reads: [
    'revenue_by_source K 616 106 4687 1.8',
    'pending_bills F 725 602 4688 10.0 0',
    'national_budget K 1331 451 4689 7.5',
    'audits K 1786 192 4690 3.2',
    'counties_budget F 1982 602 4691 10.0 0',
    'imf_weo K 2588 10 4692 0.2',
    'learning_hub K 2602 2 4693 0.0',
    'national_debt K 2607 99 4694 1.6',
    'national_gdp K 2710 34 4695 0.6',
    'population K 2748 39 4696 0.7',
    'stalled_projects K 2791 407 4697 6.8',
    'county_officials K 3202 25 4698 0.4',
    'debt_timeline K 3230 118 4699 2.0',
    'economic_indicators K 3352 167 4700 2.8',
    'fiscal_summary C 3524 86 4701 1.4 1',
  ] },
  { night: '2026-12-29', due: '2026-12-29T02:00:00Z', state: 'partly', end: null, checks: null, refreshed: null, record: null, reason: null, reads: [
    'revenue_by_source K 757 97 4661 1.6',
    'pending_bills N 857 51 4662 0.8 2',
    'national_budget N 911 23 4663 0.4 2',
    'audits K 937 185 4664 3.1',
    'counties_budget N 1126 8 4665 0.1 2',
    'imf_weo K 1137 13 4666 0.2',
    'learning_hub K 1153 2 4667 0.0',
    'national_debt K 1158 177 4668 2.9',
    'national_gdp K 1338 28 4669 0.5',
    'population K 1370 35 4670 0.6',
    'stalled_projects N 1408 6 4671 0.1 2',
    'county_officials K 1417 23 4672 0.4',
    'debt_timeline K 1444 94 4673 1.6',
    'economic_indicators K 1542 96 4674 1.6',
    'fiscal_summary N 1641 100 4675 1.7 3',
  ] },
  { night: '2026-12-28', due: '2026-12-28T02:00:00Z', state: 'partly', end: null, checks: null, refreshed: null, record: null, reason: null, reads: [
    'revenue_by_source K 619 104 4631 1.7',
    'pending_bills K 727 290 4632 4.8',
    'national_budget K 1024 254 4633 4.2',
    'audits K 1282 219 4634 3.6',
    'counties_budget K 1506 263 4635 4.4',
    'imf_weo K 1774 10 4636 0.2',
    'learning_hub K 1789 2 4637 0.0',
    'national_debt K 1796 110 4638 1.8',
    'national_gdp K 1912 35 4639 0.6',
    'population K 1951 40 4640 0.7',
    'stalled_projects K 1996 394 4641 6.6',
    'county_officials K 2395 31 4642 0.5',
    'debt_timeline K 2431 100 4643 1.7',
    'economic_indicators K 2536 107 4644 1.8',
    'fiscal_summary N 2648 170 4645 2.8 3',
  ] },
  { night: '2026-12-27', due: '2026-12-27T03:00:00Z', state: 'partly', end: null, checks: null, refreshed: null, record: null, reason: null, reads: [
    'revenue_by_source K 869 90 4599 1.5',
    'pending_bills F 964 159 4600 2.7 4',
    'national_budget F 1128 77 4601 1.3 5',
    'audits K 1210 217 4602 3.6',
    'counties_budget F 1432 13 4603 0.2 4',
    'imf_weo K 1450 11 4604 0.2',
    'learning_hub K 1465 3 4605 0.0',
    'national_debt K 1472 104 4606 1.7',
    'national_gdp K 1581 33 4607 0.6',
    'population K 1618 40 4608 0.7',
    'stalled_projects F 1662 6 4609 0.1 4',
    'county_officials K 1672 28 4610 0.5',
    'debt_timeline K 1704 84 4611 1.4',
    'economic_indicators K 1792 84 4612 1.4',
    'fiscal_summary K 1882 126 4613 2.1',
  ] },
  { night: '2026-12-26', due: '2026-12-26T02:00:00Z', state: 'loaded', end: null, checks: null, refreshed: null, record: null, reason: null, reads: [
    'revenue_by_source K 593 104 4570 1.7',
    'pending_bills K 701 360 4571 6.0',
    'national_budget K 1067 201 4572 3.4',
    'audits K 1273 226 4573 3.8',
    'counties_budget K 1504 225 4574 3.7',
    'imf_weo K 1735 10 4575 0.2',
    'learning_hub K 1749 3 4576 0.0',
    'national_debt K 1756 103 4577 1.7',
    'national_gdp K 1864 68 4578 1.1',
    'population K 1937 59 4579 1.0',
    'stalled_projects K 2001 338 4580 5.6',
    'county_officials K 2344 29 4581 0.5',
    'debt_timeline K 2378 108 4582 1.8',
    'economic_indicators K 2491 101 4583 1.7',
    'fiscal_summary K 2596 180 4584 3.0',
  ] },
  { night: '2026-12-25', due: '2026-12-25T02:00:00Z', state: 'partly', end: null, checks: null, refreshed: null, record: null, reason: null, reads: [
    'revenue_by_source K 590 115 4538 1.9',
    'pending_bills K 709 284 4539 4.7',
    'national_budget K 998 204 4540 3.4',
    'audits F 1206 301 4541 5.0 6',
    'counties_budget K 1513 257 4542 4.3',
    'imf_weo K 1775 13 4543 0.2',
    'learning_hub K 1792 3 4544 0.0',
    'national_debt K 1799 120 4545 2.0',
    'national_gdp K 1923 36 4546 0.6',
    'population K 1963 41 4547 0.7',
    'stalled_projects F 2008 329 4548 5.5 7',
    'county_officials K 2342 27 4549 0.5',
    'debt_timeline K 2373 94 4550 1.6',
    'economic_indicators K 2471 72 4551 1.2',
    'fiscal_summary K 2547 179 4552 3.0',
  ] },
  { night: '2026-12-24', due: '2026-12-24T02:00:00Z', state: 'partly', end: null, checks: null, refreshed: null, record: null, reason: null, reads: [
    'revenue_by_source K 594 112 4496 1.9',
    'pending_bills K 711 367 4497 6.1',
    'national_budget K 1084 223 4498 3.7',
    'audits K 1312 426 4499 7.1',
    'counties_budget K 1743 208 4500 3.5',
    'imf_weo K 1956 12 4501 0.2',
    'learning_hub K 1972 3 4502 0.0',
    'national_debt K 1979 103 4503 1.7',
    'national_gdp K 2088 51 4504 0.9',
    'population K 2143 70 4505 1.2',
    'stalled_projects K 2218 229 4506 3.8',
    'county_officials K 2452 28 4507 0.5',
    'debt_timeline K 2485 177 4508 3.0',
    'economic_indicators K 2667 144 4509 2.4',
    'fiscal_summary C 2816 172 4510 2.9 1',
  ] },
  { night: '2026-12-23', due: '2026-12-23T02:00:00Z', state: 'partly', end: null, checks: null, refreshed: null, record: null, reason: null, reads: [
    'revenue_by_source K 591 100 4471 1.7',
    'pending_bills F 696 152 4472 2.5 4',
    'national_budget F 852 79 4473 1.3 5',
    'audits F 936 92 4474 1.5 5',
    'counties_budget F 1033 72 4475 1.2 6',
    'imf_weo K 1109 13 4476 0.2',
    'learning_hub K 1127 2 4477 0.0',
    'national_debt F 1134 108 4478 1.8 8',
    'national_gdp K 1248 68 4479 1.1',
    'population K 1321 36 4480 0.6',
    'stalled_projects F 1361 5 4481 0.1 4',
    'county_officials K 1371 27 4482 0.5',
    'debt_timeline K 1403 78 4483 1.3',
    'economic_indicators K 1486 95 4484 1.6',
    'fiscal_summary K 1587 93 4485 1.6',
  ] },
  { night: '2026-12-22', due: '2026-12-22T02:00:00Z', state: 'partly', end: null, checks: null, refreshed: null, record: null, reason: null, reads: [
    'revenue_by_source K 612 113 4448 1.9',
    'pending_bills F 729 405 4449 6.7 6',
    'national_budget K 1141 159 4450 2.7',
    'audits F 1304 91 4451 1.5 3',
    'counties_budget F 1400 529 4452 8.8 6',
    'imf_weo K 1934 12 4453 0.2',
    'learning_hub K 1951 2 4454 0.0',
    'national_debt F 1958 143 4455 2.4 8',
    'national_gdp K 2106 36 4456 0.6',
    'population K 2147 37 4457 0.6',
    'stalled_projects K 2189 24 4458 0.4',
    'county_officials K 2218 42 4459 0.7',
    'debt_timeline K 2266 105 4460 1.7',
    'economic_indicators K 2376 98 4461 1.6',
    'fiscal_summary K 2478 153 4462 2.5',
  ] },
  { night: '2026-12-21', due: '2026-12-21T02:00:00Z', state: 'partly', end: null, checks: null, refreshed: null, record: null, reason: null, reads: [
    'revenue_by_source K 631 86 4427 1.4',
    'pending_bills F 720 229 4428 3.8 6',
    'national_budget K 953 116 4429 1.9',
    'audits F 1071 87 4430 1.4 3',
    'counties_budget K 1161 127 4431 2.1',
    'imf_weo K 1292 10 4432 0.2',
    'learning_hub K 1305 1 4433 0.0',
    'national_debt F 1309 79 4434 1.3 8',
    'national_gdp K 1390 24 4435 0.4',
    'population K 1416 25 4436 0.4',
    'stalled_projects K 1444 3 4437 0.0',
    'county_officials K 1450 32 4438 0.5',
    'debt_timeline K 1485 75 4439 1.2',
    'economic_indicators K 1563 43 4440 0.7',
    'fiscal_summary K 1610 141 4441 2.4',
  ] },
  { night: '2026-12-20', due: '2026-12-20T03:00:00Z', state: 'partly', end: null, checks: null, refreshed: null, record: null, reason: null, reads: [
    'revenue_by_source K 841 93 4406 1.6',
    'pending_bills F 937 542 4407 9.0 6',
    'national_budget K 1483 293 4408 4.9',
    'audits F 1779 82 4409 1.4 3',
    'counties_budget K 1865 201 4410 3.4',
    'imf_weo K 2069 13 4411 0.2',
    'learning_hub K 2085 1 4412 0.0',
    'national_debt F 2089 101 4413 1.7 8',
    'national_gdp K 2193 38 4414 0.6',
    'population K 2234 30 4415 0.5',
    'stalled_projects K 2267 20 4416 0.3',
    'county_officials K 2290 21 4417 0.4',
    'debt_timeline K 2314 84 4418 1.4',
    'economic_indicators K 2401 56 4419 0.9',
    'fiscal_summary K 2460 352 4420 5.9',
  ] },
  { night: '2026-12-19', due: '2026-12-19T02:00:00Z', state: 'partly', end: null, checks: null, refreshed: null, record: null, reason: null, reads: [
    'audits F 562 227 4381 3.8 3',
    'counties_budget K 792 558 4382 9.3',
    'imf_weo K 1355 9 4383 0.1',
    'learning_hub K 1367 2 4384 0.0',
    'national_debt F 1372 602 4385 10.0 0',
    'national_gdp F 1978 178 4386 3.0 9',
    'population K 2160 31 4387 0.5',
    'stalled_projects K 2195 21 4388 0.4',
    'county_officials F 2220 46 4389 0.8 9',
    'debt_timeline K 2270 169 4390 2.8',
    'economic_indicators K 2444 362 4391 6.0',
    'fiscal_summary C 2810 147 4392 2.4 1',
    'national_budget X - - - - 10',
    'pending_bills X - - - - 10',
    'revenue_by_source X - - - - 10',
  ] },
];
const HELD: Record<string, { report: { words: string; url: string | null; page: number | null; published: string | null; counties: number | null }; comes_out: string | null; last_read: { at: string; figures: number } | null }> = {
  audits: {"report": {"words": "County and national reports, 2024/25", "url": "https://oagkenya.go.ke/audit-reports/auditor-generals-report-on-county-governments-county-executives-2024-2025-1/view", "page": null, "published": "2026-05-22", "counties": null}, "comes_out": "Every year", "last_read": {"at": "2026-12-31T02:24:11Z", "figures": 9539}},
  counties_budget: {"report": {"words": "Yearly county report, 2025/26", "url": "https://cob.go.ke/download/county-governments-budget-implementation-review-report-for-the-financial-year-2025-26/?wpdmdl=16482", "page": null, "published": "2026-09-25", "counties": 47}, "comes_out": "Every three months", "last_read": {"at": "2026-12-31T02:28:39Z", "figures": 421}},
  county_officials: {"report": {"words": "Current list, 47 governors", "url": "https://cog.go.ke/current-governors/", "page": null, "published": null, "counties": null}, "comes_out": null, "last_read": {"at": "2026-12-31T02:36:10Z", "figures": 47}},
  debt_timeline: {"report": {"words": "Statistical bulletin, to June 2026", "url": "https://centralbank.go.ke/wp-content/uploads/documents/75890805_Statistical-Bulletin-June-2026.pdf#page=56", "page": 56, "published": null, "counties": null}, "comes_out": null, "last_read": {"at": "2026-12-31T02:37:56Z", "figures": 14}},
  economic_indicators: {"report": {"words": "Inflation, November 2026", "url": "https://www.knbs.or.ke/wp-content/uploads/2026/11/Kenya-Consumer-Price-Indices-and-Inflation-Rates-November-2026.pdf", "page": null, "published": "2026-11-30", "counties": null}, "comes_out": "Every month", "last_read": {"at": "2026-12-31T02:39:07Z", "figures": 324}},
  fiscal_summary: {"report": {"words": "Budget estimates, 2026/27", "url": "https://www.treasury.go.ke/sites/default/files/Budget%20Books/Budget%20books%202026-2027/FY%202026%202027%20Programme%20Based%20Budget%20Book_Approved.pdf", "page": null, "published": null, "counties": null}, "comes_out": "Every year", "last_read": {"at": "2026-12-31T02:46:37Z", "figures": 5}},
  imf_weo: {"report": {"words": "World Economic Outlook", "url": "https://www.imf.org/en/Publications/WEO", "page": null, "published": "2026-10-13", "counties": null}, "comes_out": "Twice a year, in April and October", "last_read": {"at": "2026-12-31T02:28:55Z", "figures": 188}},
  learning_hub: {"report": {"words": "10 questions", "url": null, "page": null, "published": null, "counties": null}, "comes_out": null, "last_read": {"at": "2026-12-31T02:29:02Z", "figures": 10}},
  national_budget: {"report": {"words": "Yearly national report, 2025/26", "url": "https://cob.go.ke/download/national-government-budget-implementation-review-report-fy-2025-2026/?wpdmdl=16454", "page": null, "published": "2026-09-04", "counties": null}, "comes_out": "Every three months", "last_read": {"at": "2026-12-31T02:20:20Z", "figures": 14}},
  national_debt: {"report": {"words": "Debt bulletin, September 2026", "url": "https://www.treasury.go.ke/", "page": null, "published": null, "counties": null}, "comes_out": "Every month", "last_read": {"at": "2026-12-31T02:30:47Z", "figures": 49}},
  national_gdp: {"report": {"words": "2025", "url": "https://data.worldbank.org/indicator/NY.GDP.MKTP.CN?locations=KE", "page": null, "published": null, "counties": null}, "comes_out": "Every year", "last_read": {"at": "2026-12-31T02:31:28Z", "figures": 74}},
  pending_bills: {"report": {"words": "Yearly county report, 2025/26", "url": "https://cob.go.ke/download/county-governments-budget-implementation-review-report-for-the-financial-year-2025-26/?wpdmdl=16482", "page": 52, "published": "2026-09-25", "counties": 46}, "comes_out": "Every three months", "last_read": {"at": "2026-12-31T02:18:25Z", "figures": 48}},
  population: {"report": {"words": "2019 census", "url": null, "page": null, "published": null, "counties": 47}, "comes_out": "Every ten years", "last_read": {"at": "2026-12-31T02:32:11Z", "figures": 63}},
  revenue_by_source: {"report": {"words": "Yearly result, 2025/26", "url": "https://www.kra.go.ke/", "page": null, "published": null, "counties": null}, "comes_out": "Every year", "last_read": {"at": "2026-12-31T02:11:23Z", "figures": 14}},
  stalled_projects: {"report": {"words": "First quarter report, 2026/27", "url": "https://cob.go.ke/download/county-governments-budget-implementation-review-report-first-quarter-of-fy-2026-27-october-2026/?wpdmdl=16495", "page": null, "published": "2026-12-21", "counties": 18}, "comes_out": "Every three months", "last_read": {"at": "2026-12-31T02:35:35Z", "figures": 91}},
};
const OTHERS: Record<string, object> = {"county_borrowing": {"held": false, "report": null, "comes_out": null}, "cra": {"held": false, "report": null, "comes_out": "Every year"}, "opendata": {"held": false, "report": null, "comes_out": "Every year"}};
const LAST_RECORD = {"id": 4598, "domain": "opendata", "status": "completed", "dry_run": false, "started_at": "2026-12-27T03:14:14.483401+00:00", "finished_at": "2026-12-27T03:14:25.351761+00:00", "duration_seconds": 10.86836, "items_processed": 2125, "items_created": 0, "items_updated": 0, "created_at": "2026-12-27T03:14:14.483401+00:00", "errors": [], "error_count": 0, "metadata": {"source_mode": "live"}, "diagnostics_redacted": true};

const at = (due: string, seconds: number) => new Date(Date.parse(due) + seconds * 1000).toISOString().replace('.000Z', 'Z');
/** Newest first, as the server gives them. */
export const DECEMBER: Night[] = NIGHTS.map(({ night, due, state, end, checks, refreshed, record, reason, reads }) => {
  const sources = (reads.length ? reads : Object.keys(HELD).map(source => `${source} X - - - -`)).map((read): NightSource => {
    const [source, letter, start, took, job, minutes, why] = read.split(' '), began = start !== '-';
    return { source, state: STATES[letter], started_at: began ? at(due, Number(start)) : null, finished_at: began ? at(due, Number(start) + Number(took)) : null,
      minutes: began ? Number(minutes) : null, reason: why ? REASONS[Number(why)] : null, job_id: began ? Number(job) : null };
  });
  const times = sources.filter(row => row.started_at);
  return { night, due_at: due, state, started_at: times[0]?.started_at ?? null, finished_at: times.map(row => row.finished_at!).sort().at(-1) ?? null, run_finished_at: end,
    sources_total: sources.length, sources_loaded: sources.filter(row => row.state === 'loaded').length, checks, pages_refreshed: refreshed, reason,
    record_url: record, github: 'ok', github_asked_at: '2027-01-01T13:00:00Z', sources };
});

export const SOURCES = { sources: Object.entries(HELD).map(([source, { report }]) => ({ source, held: true, report })) };
export const source = (name: string) => HELD[name] ? { source: name, nightly: true, limit_minutes: 10, held: true, last_record: null, ...HELD[name] }
  : OTHERS[name] ? { source: name, nightly: false, limit_minutes: 10, last_read: null, last_record: name === 'opendata' ? LAST_RECORD : null, ...OTHERS[name] } : null;

const record = (row: NightSource) => ({ id: row.job_id, domain: row.source, status: row.state === 'loaded' ? 'completed' : 'failed', dry_run: false,
  started_at: row.started_at, finished_at: row.finished_at, created_at: row.started_at, duration_seconds: (row.minutes ?? 0) * 60,
  items_processed: row.state === 'loaded' ? 46 : 0, items_created: 0, items_updated: row.state === 'loaded' ? 46 : 0,
  errors: row.state === 'loaded' ? [] : ['Diagnostic withheld; inspect the dedicated runner logs.'], error_count: row.state === 'loaded' ? 0 : 1, metadata: {}, diagnostics_redacted: true });

export const NEEDS_A_LOOK = {
  "on_the_site": 9539,
  "held_back": {
    "total": 2,
    "page": 1,
    "page_size": 20,
    "has_more": false,
    "items": [
      {
        "id": 3,
        "place": "Homa Bay County",
        "year": "2021/22",
        "reason": {
          "code": "no_page_reference",
          "text": "We have no page number, so readers couldn’t check it."
        },
        "words": "Report of the Auditor-General on County Assembly of Homa Bay for the year ended 30 June, 2022. Preamble. I draw your attention to the contents of my report which is in…",
        "url": "https://oagkenya.go.ke/audit-reports/auditor-generals-report-on-county-governments-county-executives-2024-2025-1/view"
      },
      {
        "id": 4,
        "place": "National government",
        "year": "2024/25",
        "reason": {
          "code": "finding_text_unreadable_cid",
          "text": "The words came out of the PDF as code."
        },
        "words": "(cid:31)(cid:30)(cid:29)(cid:28)(cid:27)(cid:26)(cid:25)(cid:24)",
        "url": "https://oagkenya.go.ke/audit-reports/auditor-general-s-report-on-national-government/view#page=1"
      }
    ]
  },
  "deleted": 0,
  "files": {
    "total": 209,
    "used_by_findings": 0,
    "ids": Array.from({ length: 209 }, (_, i) => i + 1),
    "groups": [
      {
        "publisher": "Auditor-General",
        "count": 113,
        "first_added": "2025-10-03T00:00:00Z",
        "last_added": "2026-09-05T00:00:00Z"
      },
      {
        "publisher": "County treasuries",
        "count": 94,
        "first_added": "2025-10-06T00:00:00Z",
        "last_added": "2026-02-18T00:00:00Z"
      },
      {
        "publisher": "Treasury and Central Bank",
        "count": 2,
        "first_added": "2026-02-18T00:00:00Z",
        "last_added": "2026-02-18T00:00:00Z"
      }
    ]
  }
};
/** After the first finding was deleted. */
export const DELETED = { total: 1, page: 1, page_size: 20, has_more: false, items: [{
  id: 3, place: 'Homa Bay County', year: '2021/22', words: NEEDS_A_LOOK.held_back.items[0].words, deleted_at: '2027-01-01T13:30:00Z' }] };
const files = (page: number) => {
  const start = (page - 1) * 25, items = Array.from({ length: Math.max(0, Math.min(25, 209 - start)) }, (_, i) => {
    const number = 209 - start - i;
    return { id: number, title: `Made-up report ${number}`, publisher: number > 96 ? 'Auditor-General' : number > 2 ? 'County treasuries' : 'Treasury and Central Bank', added: '2026-02-18T00:00:00Z', url: number % 7 ? `https://example.com/${number}.pdf` : null };
  });
  return { total: 209, page, page_size: 25, has_more: page * 25 < 209, items };
};

const respond = (data: unknown) => Response.json(data ?? { detail: 'Nothing here' }, { status: data ? 200 : 404 });
/** Every address under /admin/sources. */
export function dataFixture(url: URL): Response {
  const [first, second] = url.pathname.replace(/^.*\/admin\/sources\/?/, '').split('/');
  if (!first) return respond(SOURCES);
  if (first === 'needs-a-look') return respond(second === 'deleted' ? DELETED : second ? files(Number(url.searchParams.get('page') ?? 1)) : NEEDS_A_LOOK);
  const night = DECEMBER.find(one => first === 'records' ? one.sources.some(row => row.job_id === Number(second)) : one.night === second);
  if (first === 'records') return respond(night ? { source: night.sources.find(row => row.job_id === Number(second))!.source, night: night.night } : null);
  if (first === 'nights') return respond(night && { night: night.night, records: night.sources.filter(row => row.job_id).map(record) });
  return respond(source(first));
}
