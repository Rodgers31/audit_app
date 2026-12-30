/**
 * The same building in one audit after another. Written by hand from the
 * findings below. `key` is the finding on our server, whose middle part is the
 * PDF page, and `quote` is the auditor's exact words. We hold the 2020/21,
 * 2022/23 and 2023/24 volumes as text only: the Auditor-General's website no
 * longer has them. The drawings are ours, not photos.
 */
export type BuildingPicture = 'hospital' | 'house' | 'offices' | 'empty';

export interface Building {
  picture: BuildingPicture; county: string; place: string; name: string; title: string;
  big: string; bigLine: string;
  facts: readonly { label: string; kes: number; wrong: boolean }[];
  audits: readonly { year: string; says: string; key: string; quote: string }[];
}

export const BUILDINGS: readonly Building[] = [
  {
    picture: 'hospital', county: 'trans-nzoia', place: 'Trans Nzoia', name: 'A hospital',
    title: 'The 350-bed hospital that was paid for in full and never finished',
    big: '70% built', bigLine: 'in June 2025. A year before, the auditor had put it at 90%.',
    facts: [{ label: 'Price agreed', kes: 1602528713, wrong: false }, { label: 'Paid', kes: 1640000000, wrong: true }],
    audits: [
      { year: '2020/21', says: 'Three lifts, the main laboratory and the maternity theatre were missing.',
        key: 'oag:15a1f266881c:p252:524', quote: 'three (3) lifts had not been installed, the main laboratory, ENT unit, 16 ICU wards and maternity theatre had not yet been constructed' },
      { year: '2021/22', says: '100 weeks late. Extra work worth KES 182.7M was never approved.',
        key: 'oag:0cc278f2ac0c:p270:567', quote: 'variations amounting to Kshs.182,698,117 were not approved' },
      { year: '2022/23', says: '98 of every 100 shillings had been paid. The builder was not there.',
        key: 'oag:e873eb8a2f5b:p251:546', quote: 'Kshs.1,577,689,119 or 98% of the contract amount had been paid and the contractor was not on site' },
      { year: '2023/24', says: 'Patients were being treated there with no certificate that it was safe to use.',
        key: 'oag:bf36d9e65b74:p260:502', quote: 'the Hospital was in use without a certificate of occupation from public health hence endangering the lives of patients' },
      { year: '2024/25', says: 'The builder had left the work. More than the full price had been paid.',
        key: 'oag:033e2aa26aa7:p323:660', quote: 'the project was incomplete and was approximated at 70% completion level even though an amount of Kshs.1,640,000,000 (or 102% of the contract amount) had been paid. The contractor was not on site and had abandoned the project' },
    ],
  },
  {
    picture: 'house', county: 'embu', place: 'Embu', name: 'A governor’s house',
    title: 'The governor’s house that has been 55% built since 2022',
    big: '55% built', bigLine: 'in 2022, in 2024 and in 2025.',
    facts: [{ label: 'Price agreed', kes: 49703439, wrong: false }, { label: 'Spent', kes: 27547999, wrong: true }],
    audits: [
      { year: '2021/22', says: '55% of the work was done. The builder was not there.',
        key: 'oag:0cc278f2ac0c:p150:302', quote: 'work certified amounted to Kshs.27,547,999 (as per valuation certificate No. 3) representing 55.4% of the contact sum. Physical inspection carried out in October, 2022 revealed that the contractor was not on site' },
      { year: '2022/23', says: 'The builder was still not there, nearly a year after it was due.',
        key: 'oag:e873eb8a2f5b:p128:269', quote: 'at the time of audit in the month of August, 2023, the Governor’s official residence was incomplete' },
      { year: '2023/24', says: 'The wood had started to rot.',
        key: 'oag:bf36d9e65b74:p137:262', quote: 'The building is deteriorating and the wood used had started to rot' },
      { year: '2024/25', says: 'Still 55% done, and still rotting.',
        key: 'oag:033e2aa26aa7:p166:357', quote: 'the project was 55% complete. Physical inspection confirmed that the contractor was not on site. Further, the building had deteriorated and the wooden elements had begun to rot' },
    ],
  },
  {
    picture: 'offices', county: 'turkana', place: 'Turkana', name: 'County offices',
    title: 'The county offices that were due in 2017 and are still not in use',
    big: '8 years late', bigLine: 'when the auditor last went, in November 2025.',
    facts: [{ label: 'Price agreed', kes: 695854432, wrong: false }, { label: 'Paid', kes: 740724014, wrong: true }],
    audits: [
      { year: '2020/21', says: 'KES 597.3M had been paid. The builder was still at work.',
        key: 'oag:15a1f266881c:p220:460', quote: 'cumulative payments amounting to Kshs.597,347,962 as at 30 June, 2021' },
      { year: '2022/23', says: 'KES 14.1M went to air conditioning that had not been put in.',
        key: 'oag:e873eb8a2f5b:p228:489', quote: 'Kshs.14,085,657 paid although the air conditioners were yet to be installed' },
      { year: '2023/24', says: 'Still not in use. The lifts had not been tested.',
        key: 'oag:bf36d9e65b74:p228:444', quote: 'the project was not yet complete and put into intended use. Lift testing and commissioning' },
      { year: '2024/25', says: 'The wiring had only just begun. The builder said the county had not paid.',
        key: 'oag:033e2aa26aa7:p281:567', quote: 'the contractor attributed the project delays directly to the County Executive failure to pay various certified progress certificates' },
    ],
  },
  {
    picture: 'empty', county: 'marsabit', place: 'Marsabit', name: 'A closed hospital',
    title: 'The hospital that was finished and left empty',
    big: 'Built, not open', bigLine: 'when the auditor last went, in July 2025.',
    facts: [{ label: 'Price at first', kes: 483369790, wrong: false }, { label: 'Price now', kes: 509445802, wrong: true }],
    audits: [
      { year: '2021/22', says: '67 of every 100 shillings had been paid. Less than half was built.',
        key: 'oag:0cc278f2ac0c:p112:198', quote: 'paid an amount of Kshs.321,615,488 (67%) of contract sum and the project had taken a total of two hundred and twenty-six (226) weeks yet the project completion level was below 50%' },
      { year: '2022/23', says: 'More than two years late. The builder was not there.',
        key: 'oag:e873eb8a2f5b:p92:187', quote: 'the contractor was not on site despite the project being behind schedule for two (2) years and seven (7) months' },
      { year: '2023/24', says: 'The price had gone up by KES 51.4M, with no reason given.',
        key: 'oag:bf36d9e65b74:p101:186', quote: 'resulting in a variation of Kshs.51,398,188, but no justification for this price increase was provided' },
      { year: '2024/25', says: 'Finished, but not open. Bats and rodents had moved in, and ceilings had fallen.',
        key: 'oag:033e2aa26aa7:p115:246', quote: 'Infestation by bats and rodents, resulting in soiling and damage of electrical fittings, tiles, ceilings, walls, bathrooms, and toilet sinks. (ii) Ceiling panels had fallen off' },
    ],
  },
];
