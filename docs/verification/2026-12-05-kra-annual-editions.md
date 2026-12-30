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

## Reviewed historical FY 2023/24 edition

The 8 July 2024 press release and physical page 1 of KRA’s FY 2023/24 infographic agree on all eight reviewed collections. The source receipts retain the exact printed unit and decimal token for PAYE, corporation tax, domestic VAT, domestic excise, Customs departmental collections, KRA’s grand total, Exchequer and agency collections. These heads have different coverage. Their sum does not establish a national subtotal or residual. [Dated press release](https://www.kra.go.ke/news-center/press-release/2122-kra-records-11-1-growth-in-revenue-collection) · [Annual infographic, page 1](https://www.kra.go.ke/images/publications/ANNUAL-REVENUE-PERFORMANCE-FY-2023-2024.-080724.pdf#page=1)

The image-only PDF uses a reviewed cell transcription indexed by the exact infographic SHA-256, page and field. The independently parsed press paragraphs retain the full acquired HTML receipt. The publisher changes the same request nonce in two known HTML fields. The adapter checks that those fields agree before masking them for the edition fingerprint. Any other page change or different PDF bytes require renewed review. A retry retains the original press acquisition and extraction IDs.

The native `revenue_by_source` job selects this sole historical cohort when explicitly configured with the exact press URL as `SEED_KRA_REVENUE_URL`. Use an owned database and the normal dry run to review the write set. The adapter does not search for or supersede other historical editions, and standard latest-release selection still uses its existing contract. Live historical registration requires separate production authorization.
