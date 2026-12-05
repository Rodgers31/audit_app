# OpenData native workbook contract (#621/#602)

This lane adds an explicit, default-off `opendata → opendata` entrypoint for the official KNBS Economic Survey 2026 Public Finance workbook. The human selected this route on 2026-10-18 within the original scope, with no new costs. Publisher remains **Kenya National Bureau of Statistics**. Existing `knbs → population` and CRA mappings retain their contracts. This is not a claim that ICT Authority formally migrated its old portal.

## Fixed source and semantics

- Official publication: https://www.knbs.or.ke/reports/2026-economic-survey/ (April 2026).
- Runtime URL: https://www.knbs.or.ke/wp-content/uploads/2026/10/Chapter-5-Public-Finance.xlsx
- Exact reviewed edition: 224617 bytes; SHA256 `887712acdb8ec673f96d6d0fd14491a5861b0450d2ffcf49aedde093a257a5d5`. A same-URL revision refuses until separately reviewed. No arbitrary input URL, discovery, login, redirects or fallback.
- Stable extraction ID: `knbs_county_revenue_2026_table_5_13`; parser `knbs-economic-survey-2026-table-5.13-v1`; worksheet `Table 5.13`, range A1:AU57. This is a worksheet/cell locator, not an invented PDF page number.
- 47 named county rows plus a separately identified published aggregate; five metrics: equitable share, conditional grant, unconditional grant, own-source revenue and total revenue. Total revenue is non-additive with its components.
- All 2208 table positions are retained: 2125 numeric cells, 53 literal dashes and 30 blank cells. Missing observations retain their original marker and a null numeric amount; they never become zero.
- Raw OOXML numeric lexemes are preserved alongside explicit two-decimal HALF_UP comparison amounts. Arithmetic uses a local Decimal context; caller precision cannot alter it. This comparison policy is not a correction to raw publisher bytes or a claim that every General-format Excel cell displays two decimals.
- Each original period label is retained. `*` means provisional, `+` means revised, unmarked means **unspecified**, never actual/final. Preserve all five footnotes exactly, including their source spelling/spacing.
- Retain each county sum, original published total and difference only when every component is numeric. Incomplete sums stay null. FY2023/24 OSR: county sum79703.14, published total79703.15, difference−0.01 million. The cause is unestablished; never rebalance, silently tolerate away, overwrite, or describe as a pipeline defect.

## Unit and edition evidence

The official [survey PDF](https://www.knbs.or.ke/wp-content/uploads/2026/04/2026-Economic-Survey.pdf), SHA256 `8e26f32b6b7a43250b7c175f24193c00332a0c00244faf0ad050f64dfb14bafc`, printed111/112 (PDF150/151), labels Table5.13 **KSh Million** for equitable/conditional/OSR/total. All384 latest-period numeric entries match the workbook at published two-decimal precision. The PDF covers two periods; the workbook expands the historical series. The unit is attributed to that table context, not to a nonexistent workbook header.

Unconditional grants X/Y are additionally corroborated by the public KNBS SDMX series `KE1,DF_PF_CG_REV,1.0/A.KE.G1311_KE001.....`: KES, attached UNIT_MULT6, financial-year code F07, observations2024=108.66 and2025=7.43 matching X52/Y52, latter provisional. Its message still declares `Test=true`; the exact bounded Chrome DOM capture is retained. This is unit/context evidence only. No SDMX message or CSV is an ingestion input.

PDF FY2024/25 Conditional/OSR/Total have `+`; workbook V/AI/AT are unmarked. The extraction records this as a supplemental edition difference and preserves the workbook’s original labels. It does not silently assign the PDF’s markers to the workbook or promote unmarked cells to final figures.

## Effects, ownership and failure

One genuine `SourceDocument` (actual KNBS publisher, official URL/title, source MD5/SHA256/byte length, edition and status metadata) and one exact `Extraction` (page_number/confidence null, worksheet/cell provenance) are appended transactionally. No budget/revenue/fiscal fact table is written. Extraction explicitly remains `source_extracted_not_publication_qualified`; the financial/publication gate is unchanged. Dry-run validates source, semantics and owner but writes no document/extraction.

Before transport, and again on the writing transaction after transport, prove the exact RUNNING native/dispatch job, durable claim, metadata shape, timestamps, entering nonce and continuous lock backend. Lock loss/foreign ownership refuses and retains uncertainty. Replay verifies strict canonical JSON types and the full source/extraction identity; mismatch or duplicates refuse rather than repair or append. Exceptions roll back effects and produce a correlated failed terminal observation through the existing CLI/worker. Unknown/unavailable inputs produce no accepted command/success effect.

The source-URL census includes all publishers/countries before validating its exact KNBS/Kenya binding. Intended JSON and timestamp values are frozen before insertion; after deferred constraints run, Core reads verify the complete source-document and extraction identity sets and exact stored values. Suppressed, altered or duplicate writes refuse and roll back, including an ORM hook changing both a row and its original mutable payload. Session-time-zone conversion preserves valid non-UTC timestamp storage. Replay retains the original observation timestamps.

## Optional release discovery

[#744](https://github.com/Rodgers31/audit_app/issues/744) uses the existing native OpenData job or dedicated admin worker. Both `SEED_OPENDATA_INGESTION_ENABLED=true` and the separately reviewed `SEED_KNBS_RELEASE_DISCOVERY_ENABLED=true` are required. Both default off. The planner's weekly date is a calendar hint. This change adds no schedule, provider, paid resource or public qualification. An authorized operator can use the existing manual trigger with dry-run first.

- The job uses KNBS's dedicated Economic Surveys catalogue and the newest dated full report page on the same verified origin. The report must select one distinct Public Finance workbook link. The catalogue and report can reuse their own ETag or Last-Modified responses from the preceding native receipt. A link replay still checks the workbook bytes. The job retains the checked time, exact official URLs, content digest, reference periods and last accepted extraction identity.
- Each check uses at most six HTTP requests, 2 MiB total response bytes, 256 KiB per listing page and 1 MiB for the workbook, with no redirects, one bounded retry per request and a 45-second discovery deadline. The existing isolated decoder remains required on credentialed runners.
- The 2026 pin uses the original independent unit evidence. A later release must declare its own KES million unit on the workbook, the recognized Table 5.13 measure and note semantics, the dated fiscal columns, and the 47 county rows and publisher Total. Its raw markers, blanks, dashes, numeric zeros and arithmetic discrepancies are retained. No workbook publication day is inferred from URL paths.
- A repeat returns the existing extraction. An alternate official URL with identical bytes records the observed link without duplicating the first source. A compatible revised workbook at a distinct official link creates a new extraction and preserves the previous version. When an already-recorded URL returns different bytes, the job quarantines the candidate with its digest and a review reason. Other schema or provenance drift also stays unaccepted.
- The official catalogue still lists 2026 as the latest release. A later edition has been exercised with a synthetic fixture. Before enabling discovery, review the supported layout and verify the approved isolated parser, dedicated worker and correlated source receipt on the intended host. This is independent of public financial reconciliation and the additional datasets tracked in [#745](https://github.com/Rodgers31/audit_app/issues/745).
