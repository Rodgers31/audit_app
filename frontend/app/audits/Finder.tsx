'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Box, Picker, SourceLine, shortAmount } from '@/components/kit';
import CountyMap, { type MapTone } from '@/components/kit/CountyMap';
import { GROUP_WORDS, ONE_FROM_EACH, POPULAR_REPORT, YEAR } from '@/data/pages/audits';
import { MINISTRY_GROUPS, officeName } from '@/data/pages/ministries';
import type { AuditVerdict, CountyVerdicts, NationalVerdicts } from '@/lib/api/auditRecords';
import { useLang } from '@/lib/i18n/LangProvider';
import { AUDITS_PAGE_WORDS } from '@/lib/i18n/messages/audits';
import { COUNTIES, county } from './places';
import { useSay, useWords } from './words';
import styles from './audits.module.css';

const TONE: Record<AuditVerdict, MapTone> = { wrong: 'red', parts: 'amberPale', clean: 'clean', unjudged: 'none' };
const MOST = 8;
/** "Muranga" and "Murang'a" are the same name. */
const fold = (text: string) => text.normalize('NFKD').replace(/[\u0300-\u036f'‘’]/g, '').toLowerCase().trim();

interface Match { name: string; kind: string; href: string }

/** How well a name answers what was typed: it starts with it, a word in it does, or it is inside. Null when it isn't there. */
function fits(name: string, typed: string): number | null {
  const words = fold(name);
  if (words.startsWith(typed)) return 0;
  if (words.includes(` ${typed}`) || words.includes(`(${typed}`)) return 1;
  return typed.length > 3 && words.includes(typed) ? 2 : null;
}

/** Any county, ministry group, office or project, from the top of the page. */
export default function Finder({ counties, national, nationalHref, onSearchAll }: {
  counties: CountyVerdicts; national?: NationalVerdicts; nationalHref: string | null; onSearchAll: (words: string) => void;
}) {
  const word = useWords(AUDITS_PAGE_WORDS);
  const say = useSay();
  const { lang } = useLang();
  const own = lang === 'sw' ? 'sw' : 'en';
  const router = useRouter();
  const list = useId();
  const [typed, setTyped] = useState('');
  const [open, setOpen] = useState(false);
  const [on, setOn] = useState(-1);

  // On a slow phone a reader can type before the page is ready, and React then empties the box. This puts the words back.
  const early = useRef<string | null>(null);
  if (early.current === null && typeof document !== 'undefined') early.current = document.querySelector<HTMLInputElement>(`[aria-controls="${list}"]`)?.value ?? '';
  useEffect(() => { if (early.current) { setTyped(early.current); setOpen(true); } }, []);

  const known = useMemo<Match[]>(() => [
    ...COUNTIES.map(({ name, href }) => ({ name, kind: word('county'), href })),
    ...MINISTRY_GROUPS.flatMap(({ slug, name }) => [
      { name: name[own], kind: word('group'), href: `/audits/ministries/${slug}` },
      ...GROUP_WORDS[slug].map(item => ({ name: item[own], kind: name[own], href: `/audits/ministries/${slug}` })),
    ]),
    ...(national?.accounts ?? []).flatMap(({ id, name, group }) => id && group ? [{
      name: officeName({ id, name }, lang, true), href: `/audits/ministries/${group}?office=${encodeURIComponent(id)}`,
      kind: MINISTRY_GROUPS.find(({ slug }) => slug === group)?.name[own] ?? word('ministry'),
    }] : []),
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the words change only with the language
  ], [national, lang, own]);

  const asked = fold(typed);
  const matches = useMemo(() => {
    if (asked.length < 2) return [];
    const seen = new Set<string>();
    return known.map(item => ({ item, at: fits(item.name, asked) })).filter(({ at }) => at !== null)
      .sort((a, b) => a.at! - b.at!).map(({ item }) => item)
      .filter(({ name }) => !seen.has(fold(name)) && seen.add(fold(name))).slice(0, MOST);
  }, [known, asked]);
  const showing = open && asked.length >= 2;

  function go(href: string) { setOpen(false); setTyped(''); router.push(href); }
  function searchAll() { setOpen(false); onSearchAll(typed.trim()); }
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    // Every match, then the search of all findings.
    const last = matches.length;
    if (event.key === 'Escape') { if (showing) { event.preventDefault(); setOpen(false); } return; }
    if (asked.length < 2) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      setOn(event.key === 'ArrowDown' ? (on >= last ? 0 : on + 1) : (on <= 0 ? last : on - 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const match = matches[Math.max(0, on)];
      if (match && on < last) go(match.href); else searchAll();
    }
  }

  const newest = counties.years[0];
  const verdictOf = (place: CountyVerdicts['places'][number]) => place.verdicts.find(({ year }) => year === newest.year)?.verdict ?? null;
  const count = newest.counts;
  const legend = ([['wrong', 'mapWrong'], ['parts', 'mapParts'], ['clean', 'mapClean'], ['unjudged', 'mapUnjudged']] as const)
    .filter(([verdict]) => count[verdict] > 0).map(([verdict, key]) => ({ tone: TONE[verdict], label: word(key, { count: count[verdict] }) }));
  const nationalCount = national?.years.find(({ year }) => year === national.year)?.counts;
  const option = (i: number) => `${list}-${i}`;

  return (
    <Box title={word('findTitle')} line={word('findLine')} meta={<span className={styles.onWide}>{newest.year}</span>}
      foot={<div className={styles.foot}>
        {nationalCount && <span className={styles.onWide}>{word('finderFoot', { clean: nationalCount.clean, total: nationalCount.total, countiesClean: count.clean, counties: count.total })}</span>}
        <span className={styles.sources}>
          <SourceLine publisher={word('auditor')} page={word('to', { from: 909, to: 914 })} href={nationalHref && `${nationalHref}#page=909`} />
          {newest.year === YEAR && <SourceLine publisher={word('auditor')} detail={word('popularPage', { page: 22 })} href={`${POPULAR_REPORT}#page=22`} />}
        </span>
      </div>}>
      <div className={styles.finder} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false); }}>
        <label>
          <svg width='20' height='20' viewBox='0 0 20 20' fill='none' stroke='currentColor' strokeWidth='2' aria-hidden='true'><circle cx='8.5' cy='8.5' r='6' /><path d='M13 13l5 5' /></svg>
          <input type='text' role='combobox' autoComplete='off' aria-label={word('findLabel')} aria-expanded={showing} aria-controls={list} aria-autocomplete='list'
            aria-activedescendant={showing && on >= 0 ? option(on) : undefined} placeholder={word('findHintShort')} data-hint={word('findHint')} value={typed}
            onChange={event => { setTyped(event.target.value); setOpen(true); setOn(-1); }} onFocus={() => setOpen(true)} onKeyDown={onKeyDown} />
          {!typed && <span aria-hidden='true' className={styles.longHint}>{word('findHint')}</span>}
        </label>
        <p role='status' className='sr-only'>{showing ? (matches.length === 1 ? word('findCountOne') : matches.length ? word('findCount', { count: matches.length }) : word('findNone')) : ''}</p>
        <div className={styles.matches} hidden={!showing}>
          {showing && !matches.length && <p>{word('findNone')}</p>}
          <ul role='listbox' id={list} aria-label={word('findLabel')}>
            {showing && [
              ...matches.map((match, i) => (
                <li key={match.href + match.name} id={option(i)} role='option' aria-selected={on === i} onMouseDown={event => event.preventDefault()} onClick={() => go(match.href)}>
                  <b>{match.name}</b><span>{match.kind}</span>
                </li>
              )),
              <li key='all' id={option(matches.length)} role='option' aria-selected={on === matches.length} onMouseDown={event => event.preventDefault()} onClick={searchAll}>
                <span>{word('findInAll', { words: typed.trim() })}</span>
              </li>,
            ]}
          </ul>
        </div>
      </div>

      <div className={styles.pick}>
        <div className={styles.pickMinistry}>
          <div className={styles.pickHead}><h3>{word('pickMinistry')}</h3><p>{word('oneEach')}</p></div>
          <ul>
            {MINISTRY_GROUPS.map(({ slug, name }) => (
              <li key={slug}><Link href={`/audits/ministries/${slug}`}>
                <span className={styles.pickName}>{name[own]}</span><b>{shortAmount(ONE_FROM_EACH[slug].kes)}</b>
                <svg width='10' height='16' viewBox='0 0 10 16' fill='none' stroke='currentColor' strokeWidth='2' aria-hidden='true'><path d='M1 1l7 7-7 7' /></svg>
                <span className={styles.pickWhat}>{say(ONE_FROM_EACH[slug].says)}</span>
              </Link></li>
            ))}
          </ul>
        </div>
        <p className={styles.orPick}>{word('orPick')}</p>
        <div className={styles.pickGroup}>
          <Picker wide label={word('chooseMinistry')} value='' onChange={slug => slug && router.push(`/audits/ministries/${slug}`)}
            options={[{ value: '', label: word('chooseMinistry') }, ...MINISTRY_GROUPS.map(({ slug, name }) => ({ value: slug, label: name[own] }))]} />
        </div>
        <div className={styles.pickCounty}>
          <h3>{word('pickCounty')}</h3>
          <Picker wide label={word('chooseCounty')} value='' onChange={id => { const place = county(id); if (place) router.push(place.href); }}
            options={[{ value: '', label: word('chooseCounty') }, ...COUNTIES.map(({ id, name }) => ({ value: id, label: name }))]} />
          <div className={styles.map}>
            <p>{word('mapLabel')}</p>
            <CountyMap maxWidth={216} label={`${word('mapLabel')}, ${newest.year}`} onChoose={id => { const place = county(id); if (place) router.push(place.href); }} legend={legend}
              counties={counties.places.map(place => {
                const verdict = verdictOf(place);
                return { id: place.key, tone: verdict ? TONE[verdict] : 'none', says: verdict ? word(`mapSays_${verdict}`) : '' };
              })} />
          </div>
        </div>
      </div>
    </Box>
  );
}
