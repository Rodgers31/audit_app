# Constitution reader summary coverage

The review uses the National Council for Law Reporting 2010 edition hosted
by Parliament. The retained PDF has 193 physical pages and SHA-256
`8fa672222d016913bd60b19c9794cb50b0457a0fae9af2aacb262d32545cb789`.
Each reader citation points to the page on which its article starts.
[Parliament's edition](https://parliament.go.ke/sites/default/files/2025-04/The_Constitution_of_Kenya_2010.pdf)

## Links checked at the start of review

| Surface | Articles linked |
| --- | --- |
| Debt, Budget and Audits | 214, 201 and 229 respectively |
| County Explorer and Transparency | 203, 217, 218, 219 |
| Learn frequently asked questions | 73, 79, 186, 201, 203, 204, 214, 227, 229 |
| Learn glossary | 202, 206, 209, 210, 211, 214, 221, 225, 227, 228, 229 |
| Learn quiz | 1–3, 6–7, 16, 19, 22, 25, 27, 31, 33, 35, 37, 43, 47, 73, 76, 79, 83, 96–98, 104, 118, 140, 145, 152, 155–156, 161, 163, 176–177, 179, 187, 189, 196, 201, 203–204, 206, 209–210, 212, 216, 221, 226–229, 255, 257, 260 |
| Learn Government Explorer, Why This Matters and Auditor-General guide | 95, 201 and 229 respectively |

Reader navigation, search, saved articles and in-text cross-references can
also open any of the 264 articles. The table lists the destinations selected
explicitly in the product's explanatory surfaces.

## Public finance and devolution

This batch verifies all of Chapter 12 against physical pages 120–137.
The original four reviewed notes from #1175 and their citations are included
in that coverage. Chapter 11 citations cover 174, 176–177, 179–180, 185–187,
189, 193 and 196 on physical pages 106–119. These include the articles linked
from Learn and the chapter's existing notes. The article bodies remain the
bundled transcription.

## Complete article review

The reader now has a source-linked plain-English note for every article
from 1 through 264. The bundled transcriptions and chapter metadata
remain as reviewed in #1175, apart from the text check below. The availability fallback is exercised using
a missing-note fixture.

| Reviewed batch | Articles | Pull request |
| --- | ---: | --- |
| Republic, constitutional foundations and citizenship | 1–18 | #1198 |
| Bill of Rights | 19–59 | #1201 |
| Land, leadership and representation | 60–92 | #1203 |
| Legislature | 93–128 | #1206 |
| Executive | 129–158 | #1209 |
| Judiciary | 159–173 | #1210 |
| Devolution and public finance | 174–231 | #1197, #1211 |
| Public service, national security, commissions and independent offices | 232–254 | #1213 |
| Amendment, general provisions and transition | 255–264 | #1212 |

Article 14(5) differs across editions. Parliament's edition, which the reader
now follows, limits it to a person who had ceased to be a citizen "on the
effective date". The [National Council for Law Reporting's revised 2012 edition, physical page 17](https://www.ombudsman.go.ke/sites/default/files/2023-09/Constitution-of-Kenya-2010.pdf#page=17) words
the date differently. It is hosted by the Commission on Administrative Justice
and has SHA-256 `6e149b2f5964b1ac458a1b5191332f764223bf27f94a088a594cc7a00f39d1d3`.

## Official text check

On 22 December 2026 all 264 articles were compared with the retained PDF by
`frontend/scripts/check-constitution-text.py`. The transcription had come from
Wikisource. It differed in 20 articles and four titles, and all of them now
follow the PDF. `frontend/__tests__/constitutionText.test.ts` keeps them that way.

The PDF carries printing slips, and the reader shows them as printed: "amendeds"
in 115(3), "under (5)(b)" in 115(6), "under 177(1)(b)" in 90(1), "in 255(1)" in
257(10), letters (e) and (f) in 41(3), a second (b) in 234(3), "other that" in
260, no dash before the list in 89(7) and 152(9), and a closing comma in 264.

The Kiswahili links reviewed in #1172 use physical pages in the standalone
[Uraia Trust translation](https://uraia.or.ke/wp-content/uploads/2026/09/Katiba-ya-Kenya.pdf).
They are available in both the plain-English and official-text modes.
