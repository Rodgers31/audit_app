# Debt-to-GDP context verification

The [debt blueprint](../../../ui-ux-audit-2026-11/index.html#b-debt) places Debt-to-GDP after the cost charts. The [signal rule](../../../ui-ux-audit-2026-11/index.html#s-rule) uses neutral ink for a nominal Debt-to-GDP figure. The section gives the reference year, published basis and source. A missing or incompatible figure stays unavailable. The debt distress assessment is separate.

| Viewport or state | Capture |
| --- | --- |
| 360px | [Approved instructions and dated context](comparison-360.webp) |
| 768px | [Approved instructions and dated context](comparison-768.webp) |
| 1440px | [Approved instructions and dated context](comparison-1440.webp) |
| 360px dark | [Dated context](dark-360.webp) |
| 360px | [Unavailable figure](unavailable-360.webp) |

The browser proof uses the existing synthetic debt overview fixture. The production snapshot and broader series were checked read-only. They agree on the 2025 WEO ratio and data acquisition timestamp. The October 2026 IMF workbook confirms the published 2025 value, the actual-year boundary for that release and Kenya's reporting and coverage metadata for the WEO series. The figure uses the WEO series name and labels the API timestamp as the data snapshot. The independently qualified CBK and World Bank fallback retains its own sources and dates. [AuditGava debt snapshot](https://www.auditgava.com/api/v1/debt/national) · [AuditGava WEO series](https://www.auditgava.com/api/v1/debt/broader) · [IMF WEO database and October 2026 workbook](https://data.imf.org/datasets/WEO)

The verification below relates to the original dated context in [#1038](https://github.com/Rodgers31/audit_app/pull/1038).

The production build, TypeScript, lint, 77 focused Jest tests and four Chromium and WebKit cases passed. Chromium checked 360, 390, 430, 768, 1024, 1280 and 1440px in both themes. It found no overflow, with targets of at least 44px, body text of at least 14px, reduced-motion support and no scoped WCAG 2.1 A/AA violations. Keyboard focus returned to the evidence button after Escape.

The merge rehearsal with [#1033](https://github.com/Rodgers31/audit_app/pull/1033) was clean. [#1021](https://github.com/Rodgers31/audit_app/pull/1021) replaces the section immediately after the insertion and produced one conflict in `DebtPageClient.tsx`. The local resolution retained the approved cost charts, then the new Debt-to-GDP section, then the loan register and its existing props.

## Observed history

The October 2026 workbook has SHA-256 `2aa4f70a05931197b41ed7e0202dc56eee8d816858ac14521e4f8f5dbc38696c`. Its `Countries` sheet, row 7698, identifies `IMF.RES:WEO(9.0.0)`, `KEN.GGXWDG_NGDP.A` and the 13 October 2026 release. Cell `P7698` gives 2025 as the latest actual year. Cells `O7698` and `S7698` describe calendar years averaged from July–June fiscal years. Cell `Y7698` specifies central government as Kenya's coverage under the IMF's general government series label. The 2025 value in `BW7698` is 71.269%, which rounds to the nationally published 71.3%. The next cell contains the 2026 estimate, 72.913%. [IMF workbook](https://data.imf.org/-/media/iData/External-Storage/Documents/0FA3DC49A04D446E9D69DBEB29979E1C/en/WEOOct2026all.xlsx) · [IMF actual-data methodology](https://data.imf.org/en/Datasets/WEO/Frequently-Asked-Questions)

All 34 ratios from 1998–2031 in the retained October 27 export and the current public November 23 acquisition matched the workbook at DataMapper's one-decimal precision. The November writer's IMF job 3832 confirms a successful DataMapper acquisition at `2026-11-23T02:21:39.918793+00:00`. The public national and broader endpoints reported that exact acquisition and a 2025 ratio of 71.3%. The read-only history field qualifies only these two reviewed DataMapper acquisitions and checks the full stored four-decimal ratio digest. A later acquisition needs its own release review, even if its rounded ratios coincide. [October export](../../../../backend/tests/fixtures/imf/accepted-2026-10-27.json) · [November writer receipt](https://github.com/Rodgers31/audit_app/actions/runs/45099060621/job/137446600996) · [National snapshot](https://www.auditgava.com/api/v1/debt/national) · [Broader series](https://www.auditgava.com/api/v1/debt/broader)

The chart plots annual ratios through the workbook cutoff and ends at the exact national reference year and displayed value. A publisher gap breaks the line and remains visible in the chart table. The CBK and World Bank fallback and the existing broader series retain their own contracts. The added history uses the WEO ratio directly and requires no currency conversion or new writer.

Disposable database tests cover the exact snapshot, changed stored values, a missing cutoff, a later acquisition with the same ratios and a forecast beyond the workbook boundary. A production Next.js build rendered the chart from the local PostgreSQL API in Chromium and WebKit. The chart passed scoped axe checks, and the fixture browser test verified the line gap, chart table and keyboard disclosure.

## Repeat publication

The April archive is 5,585,205 bytes with SHA-256 `b29239cb48f8b895d1e526070c4fde01147bc8f6bd3b86f636363bb6bd87fe7a`. Both editions use dataset label `IMF.RES:WEO(9.0.0)`. The Kenya debt-ratio row distinguishes them by the publication timestamp in `L7698`. Both `P7698` cells mark 2025 as the latest actual year; `O7698`, `S7698` and `Y7698` specify calendar-year averages and central-government coverage. The 2024 actual in `BV7698` moved from 67.338% to 67.306%. The 2025 actual in `BW7698` moved from 69.334% to 71.269%. The 2026 values in `BX7698` remain estimates. [April workbook](https://data.imf.org/-/media/iData/External-Storage/Documents/2F78EE59F79143A7921E5E203D3AAA80/en/WEOApr2026all.xlsx) · [October workbook](https://data.imf.org/-/media/iData/External-Storage/Documents/0FA3DC49A04D446E9D69DBEB29979E1C/en/WEOOct2026all.xlsx)

The native workbook path verifies the original bytes and each Kenya series's publisher cutoff. The four cutoffs are in `P7659` (growth), `P7661` (nominal GDP), `P7690` (net lending) and `P7698` (debt-to-GDP). A repeat of a complete workbook cohort retains its original acquisition. Public national, sustainability and broader reads select the latest reviewed publisher release in storage and verify its retained cohort. A later unversioned acquisition can be stored for the existing acquisition history while the accepted ratio and source receipt remain available. Unknown workbooks need source review before publication.
