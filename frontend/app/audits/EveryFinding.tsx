'use client';

import { keepPreviousData, useQueries } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Box, Button, DidNotLoad, FindingCard, LinkButton, Loading, OpenFinding, Picker, SearchField, findingTitle } from '@/components/kit';
import { MINISTRY_GROUPS, isMinistryGroup } from '@/data/pages/ministries';
import { getFindings, type AuditFinding, type FindingLevel, type FindingsAsked, type FindingsPage } from '@/lib/api/auditRecords';
import { useLang } from '@/lib/i18n/LangProvider';
import { AUDITS_PAGE_WORDS } from '@/lib/i18n/messages/audits';
import { auditRecordQueries } from '@/lib/react-query/useAuditRecords';
import { COUNTIES, county } from './places';
import { biggestPieceFirst } from './pieces';
import { saveFindings } from './saveCsv';
import type { useAddress } from './useAddress';
import { useWords } from './words';
import styles from './audits.module.css';

type Scope = 'county' | 'national';
const FIRST = 2;
const STEP = 20;
const AT_A_TIME = 50;
/** A shared link can't make the page read more than this at once. */
const MOST_STEPS = 20;
/** Twenty answers. More than this and a phone waits too long: the page says how to get the rest. */
export const MOST_SAVED = 1000;
const LEVELS = ['serious', 'warning', 'note'] as const satisfies readonly FindingLevel[];

const size = (finding: AuditFinding) => LEVELS.indexOf(finding.level) * 10_000 - Number(finding.year.slice(0, 4));

/** Puts the two lists together: most serious first, then the newest. Where they are equal, one from each in turn. */
export function together(lists: readonly (readonly AuditFinding[])[], most = Infinity): AuditFinding[] {
  const at = lists.map(() => 0);
  const all: AuditFinding[] = [];
  let last = -1;
  while (all.length < most) {
    let next = -1;
    lists.forEach((list, i) => {
      if (at[i] >= list.length) return;
      const gap = next < 0 ? -1 : size(list[at[i]]) - size(lists[next][at[next]]);
      if (gap < 0 || (gap === 0 && next === last)) next = i;
    });
    if (next < 0) break;
    all.push(lists[next][at[next]++]);
    last = next;
  }
  return all;
}

export default function EveryFinding({ address, years, nationalYear }: {
  address: ReturnType<typeof useAddress>; years: readonly string[]; nationalYear: string | undefined;
}) {
  const word = useWords(AUDITS_PAGE_WORDS);
  const { lang } = useLang();
  const own = lang === 'sw' ? 'sw' : 'en';
  const { asked, choose } = address;
  const words = asked.get('q') ?? '';
  const place = asked.get('place') ?? '';
  const group = isMinistryGroup(place) ? place : undefined;
  const chosenCounty = group ? undefined : county(place)?.id;
  const year = years.find(known => known === asked.get('year'));
  const level = LEVELS.find(known => known === asked.get('level'));

  // The box follows the typing. The search waits for a pause.
  const [typed, setTyped] = useState(words);
  useEffect(() => { setTyped(words); }, [words]);
  useEffect(() => {
    if (typed === words) return undefined;
    const wait = window.setTimeout(() => choose({ q: typed, more: null, finding: null }), 350);
    return () => window.clearTimeout(wait);
  }, [typed, words, choose]);

  const q = words.trim().length >= 2 ? words.trim() : undefined;
  const narrowed = !!(q || group || chosenCounty || year || level);
  // How far the reader has gone and what is open are in the address too, so a shared link shows the same.
  const steps = Math.min(MOST_STEPS, Math.max(0, Math.floor(Number(asked.get('more')) || 0)));
  const open = asked.get('finding');
  const narrow = (next: Record<string, string | null>) => choose({ ...next, more: null, finding: null });
  const wanted = (narrowed ? STEP : FIRST) + steps * STEP;

  const scopes: Scope[] = group ? ['national'] : chosenCounty ? ['county'] : ['county', 'national'];
  const ask = (scope: Scope): FindingsAsked => ({
    scope, ...(chosenCounty && { county: chosenCounty }), ...(group && { group }), ...(year && { year }), ...(level && { level }), ...(q && { q }), limit: STEP,
  });
  const deep = Math.ceil(wanted / STEP);
  const wants = scopes.flatMap(scope => Array.from({ length: deep }, (_, i) => ({ scope, page: i + 1 })));
  const reads = useQueries({
    queries: wants.map(({ scope, page }) => ({
      ...auditRecordQueries.findings({ ...ask(scope), ...(page > 1 && { page }) }), placeholderData: page === 1 ? keepPreviousData : undefined,
    })),
  });
  const answers = scopes.map(scope => reads.filter((_, i) => wants[i].scope === scope).map(({ data }) => data as FindingsPage | undefined));
  const first = answers.map(([page]) => page);
  const waiting = reads.some(({ isPending, isPlaceholderData }) => isPending || isPlaceholderData);
  const failed = reads.filter(({ isError }) => isError);
  const ready = first.every(Boolean);

  const total = first.flatMap(page => page?.total ?? []).reduce((sum, count) => sum + count, 0);
  // Only as far as every list has been read, so a card never jumps in above another.
  const lists = answers.map(pages => { const end = pages.findIndex(page => !page); return pages.slice(0, end < 0 ? undefined : end).flatMap(page => page!.findings); });
  const known = answers.every((pages, i) => pages.every(Boolean) || !first[i]?.total || lists[i].length >= first[i].total) ? wanted : Math.min(wanted, ...lists.map(list => list.length));
  const shown = ready ? together(lists, known) : [];
  const left = Math.min(STEP, total - shown.length);

  const cover = ready ? scopes.flatMap((scope, i) => {
    const page = first[i]!;
    if (page.total === null) {
      if (scope === 'county') return [];
      return [word(page.absent_reason === 'report_not_read_to_the_end' ? 'stillReading' : 'nationalNotRead', { year: year ?? nationalYear ?? '' })];
    }
    return [scope === 'county' ? word(year ? 'countyCoverYear' : 'countyCover', { count: page.total.toLocaleString('en-KE'), since: years[years.length - 1], year: year ?? '' })
      : word('nationalCover', { count: page.total.toLocaleString('en-KE'), year: year ?? nationalYear ?? '' })];
  }) : [];

  const [saving, setSaving] = useState<{ state: 'busy' | 'done' | 'failed'; count?: number; total?: number } | null>(null);
  async function save() {
    setSaving({ state: 'busy' });
    try {
      const all = await Promise.all(scopes.map(async (scope, i) => {
        const found = first[i]?.total;
        if (!found) return [];
        const count = Math.min(MOST_SAVED, found);
        const pages: AuditFinding[][] = [];
        // Two at a time for each list, so our server is never asked for more than four at once.
        for (let page = 1; (page - 1) * AT_A_TIME < count; page += 2) {
          const both = [page, page + 1].filter(n => (n - 1) * AT_A_TIME < count);
          pages.push(...(await Promise.all(both.map(n => getFindings({ ...ask(scope), limit: AT_A_TIME, page: n })))).map(answer => answer.findings));
        }
        return pages.flat();
      }));
      const rows = together(all, MOST_SAVED);
      saveFindings('audit-findings', rows);
      setSaving({ state: 'done', count: rows.length, total });
    } catch {
      setSaving({ state: 'failed' });
    }
  }
  const number = (value: number) => value.toLocaleString('en-KE');

  return (
    <Box id='findings' title={word('readTitle')} line={word('readLine')}>
      <SearchField label={word('readLabel')} placeholder={word('readHint')} value={typed} onChange={setTyped} />
      <div className={styles.filters}>
        <Picker label={word('place')} value={group ?? chosenCounty ?? ''} onChange={value => narrow({ place: value })}
          options={[{ value: '', label: word('place') }, ...MINISTRY_GROUPS.map(({ slug, name }) => ({ value: slug, label: name[own] })), ...COUNTIES.map(({ id, name }) => ({ value: id, label: name }))]} />
        <Picker label={word('allYears')} value={year ?? ''} onChange={value => narrow({ year: value })} options={[{ value: '', label: word('allYears') }, ...years.map(value => ({ value, label: value }))]} />
        <Picker label={word('howSerious')} value={level ?? ''} onChange={value => narrow({ level: value })}
          options={[{ value: '', label: word('howSerious') }, ...LEVELS.map(value => ({ value, label: word(`level_${value}`) }))]} />
        {narrowed && <Button onClick={() => { setTyped(''); narrow({ q: null, place: null, year: null, level: null }); }}>{word('clear')}</Button>}
      </div>
      <p role='status' className={styles.small}>{waiting && !ready ? '' : ready && [
        narrowed && (total === 1 ? word('foundOne') : total > 0 ? `${word('found', { count: number(total) })}` : word('foundNone')),
        (!narrowed || scopes.length === 2 || first.some(page => page!.total === null)) && cover.join('. '),
      ].filter(Boolean).join(narrowed && total > 0 ? ': ' : ' ')}</p>
      {failed.length > 0 && !ready ? <DidNotLoad title={word('readTitle')} onRetry={() => failed.forEach(read => read.refetch())} retrying={failed.some(({ isFetching }) => isFetching)} />
        : !ready ? <Loading label={word('loading')} height={220} width={1140} />
          : <div className={styles.cards} aria-busy={waiting}>{shown.map(finding => (finding.key === open
            ? <div key={finding.key} className={styles.opened}>
              <OpenFinding finding={biggestPieceFirst(finding)} noReport={finding.report.url_absent_reason} headingId='open-finding' />
              <Button onClick={() => choose({ finding: null })}>{word('close')}</Button>
            </div>
            : <FindingCard key={finding.key} finding={finding} showYear action={<LinkButton onClick={() => choose({ finding: finding.key })} aria-label={`${word('readWhole')}: ${findingTitle(finding)}`}>{word('readWhole')}</LinkButton>} />))}</div>}
      {total > 0 && <div className={styles.after}>
        {left > 0 && steps < MOST_STEPS && <Button kind='main' disabled={waiting && steps > 0} onClick={() => choose({ more: String(steps + 1) })}>{word('showMore', { count: left })}</Button>}
        <Button disabled={saving?.state === 'busy'} onClick={save}>{word('download')}</Button>
        <span role='status'>{saving && (saving.state === 'busy' ? word('gettingFile') : saving.state === 'failed' ? word('notSaved')
          : word(saving.count! < saving.total! ? 'savedSome' : 'saved', { count: number(saving.count!), total: number(saving.total!) }))}</span>
      </div>}
      {failed.length > 0 && ready && <DidNotLoad onRetry={() => failed.forEach(read => read.refetch())} retrying={failed.some(({ isFetching }) => isFetching)} />}
    </Box>
  );
}
