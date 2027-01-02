import type { Night, NightSource, PostFigure, Waiting } from '@/components/admin/kit/types';

/** Made-up answers for the test-only page and the tests. No real page reads this file. */
const figure = (key: string, sentence: string, picture: PostFigure['picture'], label: string, page: number | null, early = false): PostFigure => ({
  key, group: 'counties', sentence, words: sentence, hashtags: [], page_url: '/counties', picture,
  source: { label, page, url: 'https://example.com/report.pdf' },
  proof: { shown: picture.big, printed: picture.big, unit: null, table: null, row: null, quote: null }, early,
});

export const FIGURES: Record<PostFigure['picture']['style'], PostFigure> = {
  big: figure('sample:big', 'Nairobi County owes KES 86.9 billion in unpaid bills.',
    { style: 'big', top: 'Nairobi County owes', big: 'KES 86.9 billion', bottom: 'in unpaid bills', parts: [], art: 'bills' }, 'Controller of Budget', 52),
  note: figure('sample:note', '72 of every 100 shillings the government raised went to debt.',
    { style: 'note', top: '72 of every 100 shillings the government raised went to debt', big: '72', bottom: '28 were left for everything else',
      parts: [{ label: 'Debt', value: '72', amount: 72 }, { label: 'Everything else', value: '28', amount: 28 }] }, 'Treasury, 2025/26', null, true),
  receipt: figure('sample:receipt', 'Books that don’t match are the auditor’s biggest county problem, at KES 36 billion.',
    { style: 'receipt', top: 'What the auditor questioned', big: '', bottom: '',
      parts: [{ label: 'Books don’t match', value: '36B' }, { label: 'Stalled projects', value: '14.58B' }, { label: 'Buying rules broken', value: '14.45B' }, { label: 'Staff deductions', value: '12.22B' }] },
    'Auditor-General, counties, 2024/25', null),
  stamp: figure('sample:stamp', 'Only Makueni got a clean report, out of 47 counties.',
    { style: 'stamp', top: '1 of 47 counties got a clean report', big: 'Makueni', bottom: '',
      parts: [{ label: 'Clean', value: '1', amount: 1 }, { label: 'Not clean', value: '46', amount: 46 }] }, 'Auditor-General, 2024/25', null),
  bar: figure('sample:bar', 'Narok owes suppliers 25 shillings for every 100 in a year’s budget.',
    { style: 'bar', top: '', big: '25 of every 100 shillings', bottom: 'is what Narok owes its suppliers, set against a year’s budget',
      parts: [{ label: 'Owed', value: '25', amount: 25 }, { label: 'The rest', value: '75', amount: 75 }] }, 'Controller of Budget, 2025/26', null),
};

const LOADED = [7, 12, 12, 11, 9, 14, 13, 15, 11, 14, 10, 12, 15, 0];
const SOURCES = 15;
export const sampleNight = (date: string, loaded: number, over: Partial<Night> = {}): Night => {
  const due = `${date}T02:00:00Z`, started = loaded > 0;
  const sources = Array.from({ length: SOURCES }, (_, i): NightSource => ({
    source: `sample_${i + 1}`, state: !started ? 'not_started' : i < loaded ? 'loaded' : 'no_answer',
    started_at: started ? due : null, finished_at: started ? due : null, minutes: started ? 2 : null, reason: null, job_id: started ? i + 1 : null,
  }));
  return {
    night: date, due_at: due, state: !started ? 'not_started' : loaded === SOURCES ? 'loaded' : 'partly',
    started_at: started ? due : null, finished_at: started ? due : null, run_finished_at: started ? due : null,
    sources_total: SOURCES, sources_loaded: loaded, checks: { state: started ? 'passed' : 'not_run', total: 11 }, pages_refreshed: started,
    reason: null, record_url: null, github: 'ok', github_asked_at: due, sources, ...over,
  };
};
/** Newest first, as the server gives them. */
export const NIGHTS: Night[] = LOADED.map((loaded, i) => sampleNight(new Date(Date.UTC(2026, 11, 19 + i)).toISOString().slice(0, 10), loaded)).reverse();

export const WAITING: Waiting = {
  posts_to_check: { count: 3, oldest_at: '2026-11-01T07:00:00Z' }, new_reports: { count: 2 }, findings_held_back: { count: 2 },
  mistakes: { on: false, count: null }, github: { state: 'ok', url: null, asked_at: '2027-01-01T14:00:00Z' },
};
