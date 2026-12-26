# Treasury fiscal plan editions

The National Treasury publishes both approved spending plans and a fiscal-framework column. These sources use different accounting bases. The two Programme Based Budget books print whole shillings. Their gross approved expenditure is the sum of gross voted expenditure and Consolidated Fund Services (CFS). This gross measure includes debt redemption in CFS and excludes the county equitable share. The Annex measures expenditure and net lending, including county transfers and contingency, at KES 100 million printed precision. These are plans. The fiscal summary keeps its separately qualified actual and preliminary observations.

## Reviewed editions

| Observation | Physical PDF pages | Gross voted KES | CFS KES | Gross plan KES |
| --- | --- | ---: | ---: | ---: |
| FY 2025/26 original approved, as printed in the comparison columns of Supplementary I | 11, 902 | 2,549,543,978,440 | 2,141,025,101,165 | 4,690,569,079,605 |
| FY 2025/26 Supplementary I approved | 11, 902 | 2,913,426,574,391 | 2,584,616,622,166 | 5,498,043,196,557 |
| FY 2026/27 original approved | 11, 1193 | 2,922,706,913,184 | 2,562,973,919,672 | 5,485,680,832,856 |

- The FY 2025/26 book cover is dated April 2026. Page 11 prints original and supplementary voted columns and their changes. Page 902 independently prints CFS for both stages. The National Assembly adopted the estimates on March 31, 2026. The President assented to the associated Supplementary Appropriation Bill on April 7, 2026. The assent and cover dates have separate meanings. [Treasury Supplementary I PDF](https://www.treasury.go.ke/sites/default/files/Budget%20Books/Budget%20Books%202025-2026/Supplementary-1/FY-2025-26%20PBB%20Supplementary%20I%201011-2151.pdf#page=11) · [Parliamentary adoption](https://www.parliament.go.ke/sites/default/files/2026-04/The%20Hansard%20-%20Tuesday%2C%2031%20March%202026.pdf#page=48) · [Parliamentary assent record](https://www.parliament.go.ke/node/25556)
- The FY 2026/27 approved book cover is dated June 2026. Pages 11 and 1193 span the voted and CFS summary sections. The existing one-decimal-billion presentation of this book is KES 5,485,700,000,000. Registration uses the exact whole-shilling transcription and keeps the exact source locator. [Treasury approved book PDF](https://www.treasury.go.ke/sites/default/files/Budget%20Books/Budget%20books%202026-2027/FY%202026%202027%20Programme%20Based%20Budget%20Book_Approved.pdf#page=11) · [Parliamentary assent record](https://www.parliament.go.ke/node/26031)
- The FY 2026/27 Budget Summary is dated April 30, 2026. Annex Table 2a on physical page 63 gives FY 2026/27 Budget in the sixth numeric column, with KES 4,785.2 billion expenditure and net lending, KES 1,111.8 billion financing, and KES 2,985.7 billion ordinary revenue. The adjacent Approved BPS 2026 column is a separate plan vintage. Later years there are projections. Both Treasury delivery paths have the same bytes. [Treasury Budget Summary](https://www.treasury.go.ke/sites/default/files/Budget%20summary/Budget%20Summary%20for%20the%20FY%202026_27%20Budget.pdf#page=63) · [Treasury alternate delivery](https://www.treasury.go.ke/sites/default/files/Latest%20updates/Budget%20Summary%20for%20the%20FY%202026_27%20Budget.pdf#page=63)
- FY 2025/26 Supplementary II prints KES 2,931,748,598,302 as revised voted expenditure on physical page 9. The companion on physical page 205 is labelled Supplementary I. It supplies no comparable Supplementary II CFS total. The amendment register therefore displays Supplementary I by its exact stage and leaves Supplementary II gross unavailable. [Treasury budget books](https://www.treasury.go.ke/budget-books)

No publisher-issued publication day has been verified for these three editions. Receipts preserve acquisition time separately. The reader records the printed document month or day without inferring a publication day.

| Local replay fixture | SHA-256 of original PDF |
| --- | --- |
| `fy25-supp1.pdf` | `85ba44c2cb2f6b760ef64db12432ce47929ebeab60fc8a9117150a2e097017bf` |
| `fy26-approved.pdf` | `ccb44aa1a3b5aa1b13e27d5d8a17d8c3b5a4e6fca561b6e98c9dda9e654ae9e6` |
| `summary-fy26.pdf` | `1e24992d34cb4dddefd4ad04c3f77055e6be976b8b326256a17b5312725a550b` |

## Registration and readback

From the backend directory, run `python -m scripts.register_treasury_fiscal_plans` against the approved target with the configured receipt store. It uses the native publisher GET and replays the exact parsers. Preview validates sources and existing associations without writing database rows. It retains exact acquisition bytes in the configured store.

After reviewed deployment and owner approval of the preview, run the same command with `--apply`. The transaction writes at most three edition-specific source documents, three immutable extractions and entries on the FY 2025/26 and FY 2026/27 fiscal summary rows. Existing independent source records and already qualified unrelated fiscal measures are preserved. A repeat returns the existing source and extraction IDs. A failure rolls back the batch. Retry with a fresh acquisition.

Read `/api/v1/fiscal/summary` and `/api/v1/dashboards/national/fiscal-outturns` for the separate exact edition disclosures and real chart amounts. Use the Budget fiscal-year picker and expand the source disclosure to read the exact approved gross, supplementary gross or framework plan on its own basis with physical PDF pages. Budget enhanced, Home and debt sustainability continue to consume the existing qualified measure contract. The approved-plan registration does not perform cache invalidation. Use the existing cache procedure for the approved public readback.

For local replay, provide all three byte-identical PDFs in `TREASURY_PLAN_FIXTURE_DIR` to `test_treasury_fiscal_plan_editions.py` and use an owned fiscal PostgreSQL fixture. The registration test replays the native client with the held publisher bytes. An unreviewed source edition, later fiscal year or new amendment needs a separate exact qualification before the controlled plan path can publish it.
