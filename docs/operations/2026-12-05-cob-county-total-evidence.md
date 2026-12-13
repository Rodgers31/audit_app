# FY2025/26 County Explorer evidence reconciliation

A read-only production snapshot on December 5 matched all 47 County Explorer allocation and expenditure pairs to CoB Table 2.5 on printed pages 9–10, physical PDF pages 43–44. All 47 utilization figures also matched the printed rates to two decimal places. The PDF SHA-256 is `919930622bc9fbc0c0b5cdcb566219e4f1432e7c9a3329dfd5bb23616cd33c20`. In KES millions, the county allocation sum is 648,234.41, the same as the printed total. The county expenditure sum is 496,578.36 and the printed expenditure total is 496,578.37. Both are retained at their published precision. [CoB report](https://cob.go.ke/download/county-governments-budget-implementation-review-report-for-the-financial-year-2025-26/?wpdmdl=16482#page=43) · [Issue #1022](https://github.com/Rodgers31/audit_app/issues/1022) · [County Explorer API](https://www.auditgava.com/api/v1/counties?limit=50&fiscal_year=2025%2F26)

## Existing candidates

All 47 Total rows currently link source document 2566. Forty have the following three candidates for each measure. The registered document IDs 2544, 2549 and 2566 carry the same CoB URL and PDF digest.

| Extraction · document | Stored evidence |
| --- | --- |
| 10965 · 2544 | The retained PDF digest and raw cell match. The local-cache receipt carries no successful HTTP acquisition. |
| None | The native importer declined to bind this parser envelope. Identity has no entity ID and all evidence checks are false. |
| 11334 · 2549 | The HTTP acquisition, retained PDF bytes, exact cell, identity and value independently verify. |

For Bomet, row 4433, the two cell locators are physical page 43, pdfplumber table 1, row 3, columns 4 and 7. They publish KES 10,853.28 million allocated and KES 8,718.28 million spent, with 80.33% absorption. The other two candidates describe the same cells, quantities and unit conversion. The reader now qualifies the 40 pairs from receipt 11334 and keeps genuinely different cells, values, or publisher editions conflicting. [Bomet verification API](https://www.auditgava.com/api/v1/provenance/verify/budget_lines?record_id=4433) · [Earlier exact-reacquisition case](https://github.com/Rodgers31/audit_app/pull/1105)

## Seven rows requiring new source evidence

Neither existing receipt contains the seven remaining pairs. A fresh parse restricted to the two verified pages recovers all 47 unique county positions and the 94 allocation and expenditure cells. Each row below uses pdfplumber table 1, budget column 4 and spending column 7. Amounts are in KES millions.

| County | Record | PDF page | Table row | Allocation | Spending |
| --- | ---: | ---: | ---: | ---: | ---: |
| Baringo | 4432 | 43 | 2 | 10,075.96 | 7,665.52 |
| Embu | 4437 | 43 | 7 | 9,395.13 | 6,932.91 |
| Garissa | 4438 | 43 | 8 | 13,536.09 | 10,640.38 |
| Murang’a | 4460 | 43 | 30 | 12,130.58 | 9,485.25 |
| Nyeri | 4467 | 43 | 37 | 9,441.73 | 7,881.02 |
| Vihiga | 4476 | 44 | 8 | 7,926.21 | 7,079.06 |
| Wajir | 4477 | 44 | 9 | 13,638.52 | 12,305.36 |

1. Run `preflight(session, pdf_path)` from [the backfill module](../../backend/scripts/cob_county_total_backfill.py) in a bounded `REPEATABLE READ READ ONLY` transaction and roll back. The December 5 production read-only preflight returned manifest SHA-256 `887cf8aed19cf51b8eca624b614e5542e0a91318c9dfd6661340390f16d407f7` with exactly the seven IDs above. The manifest binds the PDF, database row hashes, amounts and exact locators. Review any drift as a new plan.
2. Obtain a successful HTTP 200 acquisition of the exact PDF from the registered CoB URL and retain it through the configured durable receipt store. Once the provenance write is authorized, pass that acquisition and the approved manifest SHA-256 to `register` inside one database transaction. Registration locks the one source and seven rows, rechecks the manifest and uses the normal parser and receipt-binding functions.
3. Check the committed result through the actual County Explorer list and representative verification responses. All seven should verify both measures from the same new receipt and leave the legacy evidence and numeric values intact. A repeat invocation returns no changes. Production caches can then be refreshed through the normal authorized release flow.

The reader change needs a code rollout. A separate production provenance write is required for the seven rows to become verified. The production work here consisted of read-only diagnostics and preflight. A disposable PostgreSQL replay used a synthetic HTTP envelope around the exact CoB bytes and verified all seven registrations, refusal of local-only evidence and a mismatching manifest, and a repeat with no new receipt or row change.

The disposable public list changed from 40 conflicting and seven historical pairs to 40 verified and seven historical pairs after the reader change. A changed Bomet cell withheld only the affected allocation. The same list distinguished missing spending from a verified zero. Replaying the production preflight manifest through local registration brought the list to 47 verified pairs with every original amount intact.
