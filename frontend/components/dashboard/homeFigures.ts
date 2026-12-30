/** How Home writes its figures, and the order its counties go in. */
import type { MapTone } from '@/components/kit/CountyMap';
import type { Lang } from '@/lib/i18n/messages';
import type { CountyBudgets, Counts, HomeCounty, Verdicts } from './homeQueries';

const trim = (value: number, digits: number) => value.toFixed(digits);

/** 86.9B, 2.67B, 302M, 4.79T: the way the county report is drawn. */
export function countyAmount(kes: number): string {
  const size = Math.abs(kes);
  if (size >= 999.95e9) return `${trim(kes / 1e12, 2)}T`;
  if (size >= 9.995e9) return `${trim(kes / 1e9, 1)}B`;
  if (size >= 999.5e6) return `${trim(kes / 1e9, 2)}B`;
  if (size >= 999.5e3) return `${Math.round(kes / 1e6)}M`;
  return Math.round(kes).toLocaleString('en-KE');
}

/** 2.86T, 771B, 44B: the way national amounts are drawn. */
export const nationalAmount = (kes: number) => Math.abs(kes) >= 999.5e9 ? `${trim(kes / 1e12, 2)}T` : `${Math.round(kes / 1e9)}B`;
export const trillions = (kes: number, digits = 2) => trim(kes / 1e12, digits);

const LOCALE: Record<Lang, string> = { en: 'en-GB', plain: 'en-GB', sw: 'sw-KE' };
export const longDate = (iso: string, lang: Lang) =>
  new Intl.DateTimeFormat(LOCALE[lang], { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso.slice(0, 10)}T00:00:00Z`));
export const monthDate = (iso: string, lang: Lang) =>
  new Intl.DateTimeFormat(LOCALE[lang], { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso.slice(0, 10)}T00:00:00Z`));

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
/** 6.9 is "almost seven", 6.3 is "more than six" and 7.04 is "about seven". */
export function timesInWords(times: number, lang: Lang): { word: 'timesAlmost' | 'timesAbout' | 'timesMore'; times: string } {
  const whole = Math.floor(times + 1e-9);
  const over = times - whole;
  const say = (value: number) => lang === 'sw' ? String(value) : WORDS[value] ?? String(value);
  if (over >= 0.75) return { word: 'timesAlmost', times: say(whole + 1) };
  return { word: over <= 0.05 ? 'timesAbout' : 'timesMore', times: say(whole) };
}

/* ── The county map ── */

export const QUESTIONS = ['verdict', 'spent', 'bills'] as const;
export type Question = typeof QUESTIONS[number];
/** AuditGava's own warning mark for unpaid bills, as drawn. */
export const BILLS_MARK = 25;

const HARM = { wrong: 0, unjudged: 1, parts: 2, clean: 3 } as const;

export interface HomeData { budgets?: CountyBudgets; verdicts?: Verdicts; counts?: Counts }

/** Every county's id, worst first for this question. A county with no figure goes last. */
export function orderFor(question: Question, ids: readonly string[], { budgets, verdicts, counts }: HomeData): string[] {
  const row = new Map(budgets?.counties.map(county => [county.id, county]));
  const last = Number.POSITIVE_INFINITY;
  const rank = (id: string): number[] => {
    if (question === 'spent') return [row.get(id)?.spentPct ?? last];
    if (question === 'bills') return [-(row.get(id)?.owedPct ?? -last)];
    const verdict = verdicts?.of[id];
    // Among equal verdicts, the ones with more serious findings since 2020/21 come first.
    return [verdict ? HARM[verdict] : 4, -(counts?.of[id]?.serious ?? 0)];
  };
  const ranks = new Map(ids.map(id => [id, rank(id)]));
  return [...ids].sort((a, b) => {
    const [x, y] = [ranks.get(a)!, ranks.get(b)!];
    for (let i = 0; i < x.length; i += 1) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
    return a.localeCompare(b);
  });
}

export const VERDICT_TONE = { clean: 'clean', parts: 'amberPale', wrong: 'red', unjudged: 'amberDark' } as const satisfies Record<string, MapTone>;

export function spentTone(pct: number | null | undefined): MapTone {
  if (pct == null) return 'none';
  return pct >= 80 ? 'greenMid' : pct >= 70 ? 'greenPale' : pct >= 65 ? 'amber' : 'red';
}

export function billsTone(county: Pick<HomeCounty, 'owedPct'> | undefined): MapTone {
  const pct = county?.owedPct;
  if (pct == null) return 'none';
  return pct < 5 ? 'sand' : pct < 10 ? 'amberPale' : pct <= BILLS_MARK ? 'amber' : 'red';
}
