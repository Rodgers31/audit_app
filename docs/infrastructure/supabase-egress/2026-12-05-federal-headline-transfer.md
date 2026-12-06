# Federal audit headline transfer

Issue #481 · Local PostgreSQL 17 replay against `07bfbce6cb1869fd5ab5b60f38e404eeb362e103`.

On a cold `GET /api/v1/audits/federal` request, the audit headline joined entire
audit and extraction records to compute opinion, recurring-issue and emphasis
counts. The service now selects the audit and extraction IDs, entity and page,
and the three JSON values that supply the labels. The document read selects its
ID, title and URL. Legacy serialized JSON still uses the existing decoder. The
existing report, publication filters, table-row classification and cache key
also apply to homepage requests for `?top_findings=4`.

## Native replay

The retained [Auditor-General's FY 2024/25 national government report](https://www.oagkenya.go.ke/wp-content/uploads/2026/06/AUDITOR-GENERALS-REPORT-ON-NATIONAL-GOVERNMENT-2024-2025.pdf)
has SHA-256 `d8c72b4fbda2c920f30f79b3e0554f9965165735d220a810e6ae3994e2dbf899`.
The existing reader processed 914 of its 915 physical pages and recorded one
rejected page. The existing parser and local loader produced 1,850 audit records
from 78 votes. Both implementations used the same disposable database.

| Cold read | Completed SELECTs | Rows returned | Columns before → after | Selected value bytes before → after |
| --- | ---: | ---: | ---: | ---: |
| Headline document | 1 | 1 | 16 → 3 | 598 → 182 |
| Headline finding join | 1 | 1,850 | 32 → 9 | 6,059,244 → 213,980 |
| Table-row classification | 1 | 1,850 | 8 → 8 | 1,773,030 → 1,773,030 |
| Complete endpoint | 16 | 5,572 | Same remaining SELECTs | 10,810,914 → 4,965,234 |

The complete endpoint returned 5,845,680 fewer selected-value bytes on each cold
request order. Both warm follow-ups issued zero application SELECTs. With
the response clock fixed, the complete response bodies matched across the two
versions, including citations, disclosures and the full findings array. The
comparison also covered legacy serialized and malformed extractions, withheld
findings, and the existing 500 and 503 responses. The regression fixture places
intentionally large unused diagnostics on records and applies a separate
10,000-byte bound to the three headline SELECTs.

The measurements sum the UTF-8 length of each non-null selected value as decoded
by the PostgreSQL client. Protocol framing, TLS and pooler accounting are outside
that measure. The replay used one report and a local process cache. Hosted
verification still needs the deployed response and query-shape readbacks and a
representative seven-day pooler and workload observation. Current traffic
attribution, billed savings and the hosting decision remain open.
