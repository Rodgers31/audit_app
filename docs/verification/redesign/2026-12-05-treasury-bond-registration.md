# June 2026 Treasury bond comparison

The comparison applies to the stock of outstanding national-government domestic Treasury bonds at 30 June 2026. The Treasury's domestic debt section and the CBK's government gross domestic debt table report the same instrument and end-of-month period. Treasury bills, external bonds, interest, service and new issuance fall outside this observation.

| Edition | Published locator | Reported amount | Retained PDF SHA-256 |
| --- | --- | --- | --- |
| Treasury June 2026 | PDF p.2, section 4 Domestic Debt, end of June 2026 Treasury Bonds | KES 6,021.15 billion | `ae7afc3613ccd8557afb2754807c7a7ca73346dc799f39ef6f680f8116eee429` |
| Treasury June 2026 | PDF p.4, Annex III, T-Bonds / Jun-26 | KES 6,021,154.08 million | Same Treasury PDF |
| CBK June 2026 | PDF p.57, Table 4.1.4, FY 2025/26 June / Treasury Bonds | KES 6,021,154.1 million | `1e813b3a6f0009273a3bd9cf904e2fdf6e91cdd56425d16b2bd0d0cea8c707cd` |
| CBK December 2025 | PDF p.57, Table 4.1.4, FY 2025/26 December / Treasury Bonds | KES 5,578,982.4 million | `a056dd65b8f5dca2e5356718a87f5d11b5a5162c89979efdbab412160dc318eb` |

The June comparison uses the Treasury p.2 value and agrees at its KES 10 million precision. The more precise Annex III cell agrees with the CBK at KES 100,000 and independently reproduces the Treasury's p.2 rounding. December remains separate historical evidence. [Treasury p.2](https://pdmo.treasury.go.ke/publications/3/download#page=2) · [Treasury Annex III](https://pdmo.treasury.go.ke/publications/3/download#page=4) · [CBK June p.57](https://centralbank.go.ke/wp-content/uploads/documents/75890805_Statistical-Bulletin-June-2026.pdf#page=57) · [CBK December p.57](https://centralbank.go.ke/wp-content/uploads/documents/Statistical-Bulletin-December-2025.pdf#page=57)

Both current CBK catalogue URLs returned HTTP 200 and matched the original stored receipt digests byte for byte. The loan history resolves these exact, digest-bound editions to the current catalogue links after validating the archived receipts. Reacquisition through a current link and the original receipt continue to identify one observation. [CBK catalogue](https://centralbank.go.ke/publications/releases/statistical-bulletin/) · [Original June receipt locator](https://www.centralbank.go.ke/uploads/statistical_bulletin/75890805_Statistical%20Bulletin%20-%20June%202026.pdf#page=57) · [Original December receipt locator](https://www.centralbank.go.ke/uploads/statistical_bulletin/107371226_Statistical%20Bulletin%20-%20December%202025.pdf#page=57)

## Registration

Run `python -m scripts.register_treasury_bond_receipt --receipt-dir <local-path>` to preview the exact post-repair plan in a read-only PostgreSQL transaction. The command checks the three exact original editions, the Treasury Annex witness, and the existing verified CBK receipts. The plan binds the target database, the configured custody destination, the current row, source and receipt snapshots, and the expected write set. Present its `plan_sha256` and scope for fresh operator approval. The previous pre-repair plan and approval are superseded.

The expected starting state has principal and outstanding of KES 6,021,154,100,000 on loan 381, both bound to CBK source document 2561 and its verified June 30 observation. December 2025 remains separately verified via source document 2430. The preview must show one new Treasury document, one page-2 extraction and one supplemental comparison entry as the only database changes. [Loan figure](https://www.auditgava.com/sources/figures/loans/381) · [Issue #979](https://github.com/Rodgers31/audit_app/issues/979)

After approval, run the command with `--configured-receipt-store --apply <approved-plan-sha256>`. The transaction checks the plan again under the national-debt mutex. All three downloads use local staging. Only the exact Treasury bytes, after the page 2 and Annex III checks, are copied to configured receipt custody with digest and byte-for-byte readback. The existing row fields, prior provenance entries, dates, timestamps, source and evidence stay intact. Both register readers continue showing June 30. The figure uses the existing verified CBK balance and shows the June comparison at the Treasury's KES 10 million precision, with December as a separate historical observation.

An exact repeat checks the approved destination and reads the enrolled PDF key in that store. It reuses the existing IDs and adds no rows, provenance or durable objects. An incomplete or conflicting registration refuses. Database changes roll back together on failed readback. The content-addressed Treasury object may remain after a failed database transaction.
