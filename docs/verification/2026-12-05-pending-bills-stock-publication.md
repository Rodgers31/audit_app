# Pending-bills stock publication controls

The native job previously wrote the 30 June 2025 Treasury BROP after flagging it as behind the current publisher edition. On disposable PostgreSQL, that fallback replaced the 30 June 2026 amounts of KES 365.6 billion and 109.9 billion with the earlier KES 404.3 billion and 121.6 billion. The normal API then served the older pair. Both approved editions give two complementary national obligation populations, one for state corporations and one for ministries, departments and other national entities. [2025 final BROP, physical PDF p. 18, paragraph 18](https://www.treasury.go.ke/sites/default/files/2025-Budget-Review-and-Outlook-Paper-1.pdf#page=18) · [2026 final BROP, physical PDF p. 18, paragraph 20](https://www.treasury.go.ke/sites/default/files/BROP%20-%20Budget%20Review%20Outlook%20Paper/2026%20Budget%20Review%20and%20Outlook%20Paper....pdf#page=18)

The native writer now requires a sealed official PDF receipt and matching source cells for the complete declared population. A later genuine year-end edition preserves prior dated facts and their cell receipts. A same-date replay must match the already accepted source, reported observations and qualifications. County-coverage validation accounts for all 47 identities across reported, withheld and unreported entries. The latest valid publication can therefore disclose a partial subtotal while the dated county reader can still retrieve an earlier observation. Treasury supplies both national lines in one dated batch. The writer retains a superseded national pair and its evidence for review and exposes the active pair in the existing public summaries.

## Actual publisher cohorts

| Observation date | Release and physical locator | Native readback |
| --- | --- | --- |
| 30 June 2025 | Treasury BROP, p. 18, paragraph 18 | KES 525,900,000,000 from two components |
| 30 June 2025 | CoB annual FY 2024/25, pp. 58–60, Table 2.9 | KES 183,028,750,000 reported, 47 counties, 9 with source qualifications |
| 30 June 2026 | Treasury BROP, p. 18, paragraph 20 | KES 475,500,000,000 from two components |
| 30 June 2026 | CoB annual FY 2025/26, pp. 51–53, Table 2.10 | KES 172,526,690,000 reported, 46 counties, 23 with source qualifications. Both Nandi arms are unreported |

The absence of the Nandi stock is specific to June 2026. The newest CoB county stock and latest Treasury national stock are aligned by date. The coverage still withholds the combined total. The earlier CoB report has 47 reported county amounts and separate qualifications. Neither annual cohort supplies a qualified full combined amount. The executive and assembly aging tables are separate observations. Their aging totals and row populations cannot fill gaps in the stock table. [CoB FY 2024/25](https://cob.go.ke/download/county-governments-budget-implementation-review-report-fy-2024-25/?wpdmdl=16263#page=58) · [CoB FY 2025/26 stock](https://cob.go.ke/download/county-governments-budget-implementation-review-report-for-the-financial-year-2025-26/?wpdmdl=16482#page=51) · [CoB FY 2025/26 assembly aging, p. 55](https://cob.go.ke/download/county-governments-budget-implementation-review-report-for-the-financial-year-2025-26/?wpdmdl=16482#page=55)

A bounded search of the Treasury and CoB catalogues, publisher notices, Nandi county and Assembly catalogues, and the documents already retained in #1184 found no qualified June 2026 Nandi submission or explicitly authorized same-date Treasury or CoB stock revision. A changed upload or modification stamp needs an official revision identity and comparative review before it can replace accepted stock at the same date. [Treasury editions](https://www.treasury.go.ke/budget-review-and-outlook-paper/) · [CoB consolidated county reports](https://cob.go.ke/publications/consolidated-county-budget-implementation-review-reports/) · [Nandi downloads](https://nandi.go.ke/downloads/) · [Prior Nandi source check](https://github.com/Rodgers31/audit_app/pull/1184)

## Reproduction inputs

The opt-in test `backend/tests/test_pending_bills_stock_publication_postgres.py` reads the original publisher PDFs and listing and wrapper snapshots. Set `PENDING_BILLS_848_ARTIFACT_DIR` to their directory and `PENDING_BILLS_TEST_POSTGRES_URL` to an owned loopback PostgreSQL database with a `b83_` name. The test verifies the dated successors, stale Treasury input, incompatible population, increased and decreased values and omitted components. It also checks rollback, replay and the three public pending-bills API routes. The older-catalogue controls suppress newer links without changing either older PDF. The disputed input controls alter normalized test payloads after acquisition and retain the authentic receipts so that fixture numbers cannot become publication evidence.

| Local artifact | SHA-256 |
| --- | --- |
| `brop-2025.pdf` | `e0479eca5a318aa97d6daf11672880433b7d6a4686a09fa3d4895e09d93cf1f4` |
| `brop-2026.pdf` | `39c2e290ecdb6be0d8768344514711a5b0c6a350f0416ed81e529cded60def24` |
| `cob-annual-2025.pdf` | `825edf1e1a347016a61477002471761e5f826e540ac153d74764087bb920b213` |
| `16482.pdf` | `919930622bc9fbc0c0b5cdcb566219e4f1432e7c9a3329dfd5bb23616cd33c20` |

The 2025 CoB edition requires `cob-annual-2025-post.html` from its wrapper URL. The #1184 verification notes give the remaining publisher snapshot identities. This branch introduces no schema changes.


## Write isolation and retained legacy records

In the unguarded two-session PostgreSQL reproduction, an older Repeatable Read transaction still saw the opening snapshot after the newer publication committed. It registered 49 stale rows and caused the public reader to see four national components. The equivalent Read Committed transaction saw the accepted newer cohort and refused the old inputs. Native replacement now requires Read Committed before locking and reloads the rows after acquiring the locks. Both paths use the same original publisher PDFs.

The public reader previously used an inactive historical entry’s date when an active national declaration was undated or out of order. With the actual inactive 2025 receipt, it returned the KES 475.5 billion 2026 pair as at 30 June 2025. Date selection now requires the single active national declaration in the first position. The writer also refuses misplaced or competing active declarations. Exact replay replaces the selected dated declaration in place and preserves the original inactive entries and receipts. An undated declaration retains its evidence in history and retires after the dated pair is accepted. The public reader then sees the two dated national components.
