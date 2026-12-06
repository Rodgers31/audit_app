# KRA annual collection receipts and edition decisions

KRA's annual reporting period runs from 1 July to 30 June. Recent annual performance publications followed the close of the year in July. The FY 2022/23 and FY 2023/24 reports carry July date identifiers. KRA's FY 2024/25 releases appeared in July 2025, and its catalogue lists the FY 2025/26 performance page on 8 July 2026. The last date describes catalogue availability. Neither FY 2025/26 artifact below supplies a separately verified date of issuance or correction. The dashboard's “June 2026” label names its reporting context. [FY 2022/23 report](https://www.kra.go.ke/images/publications/ANNUAL-REVENUE-PERFORMANCE-FY-2022-2023-1372023-Final-Version.pdf) · [FY 2023/24 report](https://www.kra.go.ke/images/publications/ANNUAL-REVENUE-PERFORMANCE-FY-2023-2024.-080724.pdf) · [FY 2024/25 performance release](https://www.kra.go.ke/news-center/press-release/2232-kra-grows-revenue-by-6-8-despite-tough-economic-environment) · [FY 2025/26 annual report landing page](https://www.kra.go.ke/annual-revenue-performance-fy-2025-2026)

## FY 2025/26 evidence

The dashboard bundle's SHA-256 is `f3cf2fd1075f4af3eb0aafb92ed6c8a1e336437b2603a9dc67a28283561d03d7`. The linked 1,555,679-byte PDF has SHA-256 `1eca29e68c9e203e4d84a15f5cc6fed2aa075893f7d586d2209e6750a24d52a4`. Each pair below uses the exact issuer token in KES billions after unit conversion, before the database's existing two-place rounding. [Dashboard bundle](https://krarevenue2526testingdashboard.bolt.host/assets/index-n9eGcpF_.js) · [KRA annual PDF](https://www.kra.go.ke/images/publications/FY25-26_Annual-Revenue-Performance_.pdf)

| Observation | Dashboard field | Dashboard | KRA PDF page | KRA PDF | Decision |
| --- | --- | ---: | ---: | ---: | --- |
| Grand total collected | `overviewMetrics.totalRevenue.value` | 2,844 | 3 | 2,844 | Same published precision |
| Exchequer collections | `exchequerVsAgency.exchequer.collected` | 2,568 | 10 | 2,568 | Same published precision |
| Agency collections | `exchequerVsAgency.agency.collected` | 276.139 | 11 | 276.135 | Unresolved |
| Customs departmental collections | `customsVsDomestic.customs.value` | 988.780 | 12 | 988.757 | Unresolved |
| PAYE | `revenueStreams.PAYE.amount` | 598.807 | 13 | 598.803 | Unresolved |
| Domestic VAT | `revenueStreams.Domestic VAT.amount` | 355.255 | 13 | 355.255 | Same published precision |
| Corporation tax | `revenueStreams.Corporation Tax.amount` | 347.066 | 13 | 347.066 | Same published precision |
| Domestic excise | `revenueStreams.Domestic Excise.amount` | 61.845 | 13 | 61.844 | Unresolved |

The first two PDF figures are printed in trillions. Customs is a departmental collection total that includes agency levies. Agency, Exchequer, and the grand total retain their own cells. The displayed KRA components do not establish a tax-head partition, and the combined departmental values do not exactly reconstruct KRA's published total. The independent historical FY 2024/25 material has distinct period and edition identities. It cannot resolve a FY 2025/26 conflict. [FY 2024/25 Customs release](https://www.kra.go.ke/news-center/press-release/2238-customs-surpasses-revenue-target,-records-remarkable-kshs-3-5-billion-average-daily-collection) · [FY 2024/25 audited report](https://www.kra.go.ke/images/publications/KRA-AUDITED-FIN-STMTS-FY2024-25.pdf#page=45)

## Publication behavior and remaining acceptance

The current dashboard path uses the bounded KRA-linked PDF and independently reads these cells from the reviewed layout. A newly discovered dashboard year can take over the Budget ranking after the full eight-cell cohort qualifies. For a previously published year, each unresolved cell retains its accepted amount, publisher and receipt; the source sheet exposes both competing amounts and exact publisher links. A newly seen artifact with no confirmable PDF remains visible as an unavailable period. Older press and catalogue availability keep their existing independent contracts, and Treasury ordinary revenue remains a separate measure.

An official same-period correction requires a reviewed entry naming the affected cells, prior receipt digest, replacement dashboard and report digests, and an exact retained KRA correction notice. No correction for the genuine FY 2025/26 differences qualified during this review. Real source bytes test the hold. A controlled compatible source pair and correction notice test the positive path and replay. No active production period or accepted value was changed. A separately approved release and readback on both public domains remain necessary.
