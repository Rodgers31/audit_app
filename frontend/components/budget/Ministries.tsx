'use client';

import { useId, useLayoutEffect, useRef, useState } from 'react';
import { useYears } from '@/components/YearsProvider';
import { Box, Button, Key, PART_TONES, SmallNotes, Swatch, TextLink, TornNote, TONES, kesAmount, type Tone } from '@/components/kit';
import { AUDITOR_PICKS, AUDIT_REPORT } from '@/data/pages/budget';
import type { MinistryBudgetGroup, NationalBudget, YearPart } from '@/lib/api/budgetRecords';
import { amountInWords, monthName, roundAmount } from '@/lib/fiscal/say';
import { useLang } from '@/lib/i18n/LangProvider';
import { BUDGET_PAGE, serverName } from '@/lib/i18n/messages/budgetPage';
import { usePageWords } from '@/lib/i18n/pageWords';
import { SourcePages } from './SourcePages';
import styles from './money.module.css';

const EACH = 25e9;
/** The groups stay in one order, so a reader who changes the year finds each where it was. A new group goes last. */
const ORDER = ['education', 'energy-roads-ict', 'public-administration', 'justice-law-order', 'national-security', 'health', 'agriculture', 'environment-water', 'social-protection', 'trade-economy'];
const place = (id: string) => { const at = ORDER.indexOf(id); return at < 0 ? ORDER.length : at; };
const ON_PHONE = 6;
const TONE: readonly Tone[] = [...PART_TONES, 'grey'];
const WIDE = '(min-width: 961px)';

type Promised = MinistryBudgetGroup['promises'][number];

/** "5.04M", "18,633", "294 km", "KES 680.6B", "45.5%" */
export function promiseFigure(value: number, unit: string) {
  const plain = (digits = 0) => value.toLocaleString('en-KE', { maximumFractionDigits: digits });
  if (unit === 'million') return `${plain(2)}M`;
  if (unit === 'KES billion') return `KES ${roundAmount(value * 1e9, 1)}`;
  if (unit === 'percent') return `${plain(1)}%`;
  if (unit === 'count') return value >= 1e6 ? `${(value / 1e6).toFixed(2)}M` : plain();
  return `${plain(1)} ${unit}`;
}

/** How many months a part of a year has, and the sentence about the line that marks them. */
const PARTS = {
  'first-3-months': { months: 3, line: 'quarterLine' }, 'first-6-months': { months: 6, line: 'halfLine' }, 'first-9-months': { months: 9, line: 'threeQuarterLine' },
} as const satisfies Record<YearPart, { months: number; line: keyof typeof BUDGET_PAGE }>;

/** Far behind is red and a little behind is amber. Part of the way through a year, only that share of the promise is due. */
export function promiseTone(delivered_pct: number, months = 12): Tone {
  const reached = (delivered_pct * 12) / months;
  return reached < 60 ? 'red' : reached < 92 ? 'amber' : 'green';
}

export function Ministries({ budget, year, chosen, onChoose }: {
  budget: NationalBudget; year: string; chosen: string | null; onChoose: (group: string) => void;
}) {
  const { lang } = useLang();
  const word = usePageWords(BUDGET_PAGE);
  const panelId = useId();
  const groups = [...budget.groups].sort((a, b) => place(a.id) - place(b.id));
  const at = Math.max(0, groups.findIndex(group => group.id === chosen));
  const [shut, setShut] = useState(false);
  const [all, setAll] = useState(false);
  // On a phone the open group sits above the one that was tapped. Keep the tapped one where the finger is.
  const tapped = useRef<{ button: HTMLElement; top: number } | null>(null);
  useLayoutEffect(() => {
    const before = tapped.current;
    tapped.current = null;
    if (before) window.scrollBy(0, before.button.getBoundingClientRect().top - before.top);
  }, [at, shut]);

  const partYear = !budget.period.is_full_year;
  const part = budget.period.part && PARTS[budget.period.part];
  const firstMonths = part && word('firstMonths', { year, count: part.months });
  const label = firstMonths || word('results', { year });
  const detail = firstMonths || year;
  const anyPromises = groups.some(group => group.promises.length > 0);
  const total = amountInWords(budget.ministries.given_kes, lang)!;

  const choose = (group: MinistryBudgetGroup, button: HTMLElement) => {
    const wide = window.matchMedia?.(WIDE).matches ?? true;
    if (!wide) tapped.current = { button, top: button.getBoundingClientRect().top };
    if (group === groups[at]) { if (!wide) setShut(!shut); return; }
    setShut(false);
    onChoose(group.id);
  };

  const notes = (group: MinistryBudgetGroup, phone: boolean) => (
    <span className={phone ? styles.onPhone : styles.onWide}>
      <SmallNotes value={group.given_kes} unspent={Math.max(0, group.given_kes - group.spent_kes)} each={EACH}
        perRow={phone ? 20 : 32} noteWidth={phone ? 11 : 8} noteHeight={phone ? 8 : 7}
        label={word('groupBar', { given: `KES ${roundAmount(group.given_kes)}`, spent: `KES ${roundAmount(group.spent_kes)}` })} />
    </span>
  );
  const showAll = all || at >= ON_PHONE;

  return (
    <Box id='budget-execution' flush title={word(partYear ? 'ministriesPlan' : 'ministriesDone', { amount: total })}
      line={word(!anyPromises ? 'pickNoPromises' : partYear ? 'pickPlan' : 'pickDone')} meta={label}
      foot={<div className={styles.foot}><TextLink href='/audits/ministries'>{word('eachMinistry')}</TextLink><SourcePages sources={[budget.ministries.source]} /></div>}>
      <div className={styles.ministries}>
        <div className={styles.ministriesKey}>
          <Key items={[
            { label: partYear ? word('spentBy', { month: monthName(budget.period.covers_to, lang) }) : word('spent'), tone: 'green' },
            { label: word(partYear ? 'stillToSpend' : 'notSpent'), dashed: true },
          ]} />
          <p className={styles.small}>{word('smallNote', { each: EACH / 1e9 })}</p>
        </div>
        {groups.flatMap((group, i) => {
          const open = i === at;
          const button = (
            <button key={group.id} type='button' className={styles.group} aria-expanded={open && !shut} aria-controls={open ? panelId : undefined}
              data-open={open ? '' : undefined} data-shut={open && shut ? '' : undefined} data-later={i >= ON_PHONE && !showAll ? '' : undefined}
              onClick={event => choose(group, event.currentTarget)}>
              <span className={styles.groupTop}><span>{serverName(group.name, lang)}</span><span className={styles.figure}>{roundAmount(group.given_kes)}</span></span>
              {notes(group, false)}{notes(group, true)}
            </button>
          );
          return open ? [button, <Group key='open' id={panelId} shut={shut} group={group} detail={detail} year={year} part={part} />] : [button];
        })}
        {!showAll && groups.length > ON_PHONE && <div className={styles.more}><Button wide onClick={() => setAll(true)}>{word('showMore', { count: groups.length - ON_PHONE })}</Button></div>}
      </div>
    </Box>
  );
}

function Group({ id, group, shut, detail, year, part: soFar }: {
  id: string; group: MinistryBudgetGroup; shut: boolean; detail: string; year: string; part: typeof PARTS[YearPart] | null;
}) {
  const { national_audit: newestAudit } = useYears();
  const { lang } = useLang();
  const word = usePageWords(BUDGET_PAGE);
  const own = useId();
  const parts = group.parts.map((part, i) => ({ ...part, tone: TONE[Math.min(i, TONE.length - 1)] }));
  // "Others" is worked out from every page of the group, so its pages would drown the ones that show a figure.
  const partSources = parts.filter(part => !part.worked_out).flatMap(part =>
    part.pages.map(page => ({ ...part.source, page, link: part.source.link.replace(/#page=\d+$/, `#page=${page}`) })));
  const notes = parts.flatMap(part => part.worked_out ? [`${serverName(part.name, lang)}: ${serverName(part.worked_out, lang)}`]
    : part.one_line_of_the_office ? [`${serverName(part.name, lang)}: “${part.one_line_of_the_office}”.`] : []);
  const noted = group.offices.filter(office => office.note);
  const noteOn = (office: typeof noted[number], named: boolean) => (
    <div key={office.name} className={styles.officeNote}>
      <span className={styles.small}>{named && `${serverName(office.name, lang)}: `}{serverName(office.note!, lang)}</span>
      {office.note_source && <SourcePages sources={[office.note_source]} detail={detail} />}
    </div>
  );
  // A part that is one whole office has that office's note under it. Any other office is named.
  const partOf = (office: string) => parts.find(part => part.offices.length === 1 && part.offices[0] === office && !part.one_line_of_the_office)?.name;
  const pick = AUDITOR_PICKS.find(item => item.group === group.id);
  const own3 = lang === 'sw' ? 'sw' : 'en';

  return (
    <div id={id} role='region' aria-labelledby={`${own}-name`} className={styles.panel} data-closed={shut ? '' : undefined}>
      <div className={styles.block}>
        <div className={styles.panelTop}>
          <h3 id={`${own}-name`} className={styles.figure}>{serverName(group.name, lang)}</h3>
          <span><span className={styles.figure}>KES {roundAmount(group.given_kes, 1)}</span>
            {group.spent_pct !== null && <span className={styles.small}>{word(soFar ? 'ofEverySoFar' : 'ofEvery', { count: Math.round(group.spent_pct) })}</span>}</span>
        </div>
        <TornNote pieces={parts.map(part => ({ share: part.given_kes, tone: part.tone }))} wide={{ width: 756, height: 40 }} phone={{ width: 326, height: 48 }}
          label={parts.map(part => `${serverName(part.name, lang)}: KES ${roundAmount(part.given_kes, 1)}`).join('. ')} />
        <ul className={styles.parts}>
          {parts.map(part => <li key={part.name}><Swatch tone={part.tone} /><span>{serverName(part.name, lang)}</span><b>{roundAmount(part.given_kes, 1)}</b>
            {noted.filter(office => partOf(office.name) === part.name).map(office => noteOn(office, false))}</li>)}
        </ul>
        {noted.filter(office => !partOf(office.name)).map(office => noteOn(office, true))}
        {notes.length > 0 && <p className={styles.small}>{notes.join(' ')}</p>}
        <SourcePages sources={partSources} detail={detail} />
      </div>

      {group.promises.length > 0 && <div className={styles.block}>
        <div className={styles.promiseHead}>
          <h4 className={styles.heading}>{word('promised')}</h4>
          {soFar && group.promises.some(promise => promise.show_quarter_line) && <span className={styles.small}>{word(soFar.line)}</span>}
        </div>
        <ul className={styles.promises}>{group.promises.map(promise => <Promise key={promise.name} promise={promise} months={soFar?.months} />)}</ul>
        <SourcePages sources={group.promises.map(promise => promise.source)} detail={detail} />
      </div>}

      {pick && <div className={styles.asked}>
        <div className={styles.askedRow}>
          <p className={styles.small}>{word('questioned', { office: pick.office[own3] })}</p>
          <SourcePages detail={AUDIT_REPORT.year} sources={[pick.page, pick.amountPage].map(page => ({
            publisher: AUDIT_REPORT.publisher[own3], title: AUDIT_REPORT.title, page, link: `${AUDIT_REPORT.url}#page=${page}`,
          }))} />
        </div>
        <h4 className={styles.heading}>{pick.title[own3]}</h4>
        <blockquote lang='en'>“{pick.quote}”</blockquote>
        <p><span className={styles.small}>{pick.label[own3]}</span><span className={`${styles.figure} ${pick.inQuestion ? styles.red : ''}`}>{kesAmount(pick.kes)}</span></p>
        <div className={`${styles.askedRow} ${styles.askedFoot}`}>
          <p className={styles.small}>{year === AUDIT_REPORT.year ? word('auditSame', { year }) : word('auditYear', { year: newestAudit })}</p>
          <TextLink href={`/audits/ministries/${group.id}`}>{word('everythingQuestioned')}</TextLink>
        </div>
      </div>}
    </div>
  );
}

/** `months` is how much of the year the report covers. Only a promise that builds up over the year is held to it. */
function Promise({ promise, months }: { promise: Promised; months: number | undefined }) {
  const { lang } = useLang();
  const word = usePageWords(BUDGET_PAGE);
  const promised = promiseFigure(promise.promised, promise.unit);
  const missing = promise.delivered === null;
  const pct = promise.delivered_pct;
  const due = promise.show_quarter_line ? months : undefined;
  // A dash in the report means nothing was reported. Anything else is a figure we can't use.
  const delivered = promise.delivered === null
    ? word(/^[-–—]$/.test(promise.delivered_printed.trim()) ? 'noneReported' : 'notReported')
    : promiseFigure(promise.delivered, promise.unit);
  const name = serverName(promise.name, lang);
  return (
    <li>
      <div className={styles.promiseTop}>
        <span>{name}</span>
        <span><span className={`${styles.figure} ${missing ? styles.red : ''}`}>{delivered}</span><span className={styles.small}>{word('ofPromised', { promised })}</span></span>
      </div>
      <div className={styles.promiseBar} data-missing={missing ? '' : undefined} role='img' aria-label={word('promiseBar', { name, delivered, promised })}>
        {!missing && pct !== null && <i style={{ width: `calc((100% + 3px) * ${Math.min(1, Math.max(0, pct / 100))})`, background: TONES[promiseTone(pct, due)].fill }} />}
        {due && <s style={{ left: `${(due / 12) * 100}%` }} />}
      </div>
      {promise.delivered_absent_reason && <span className={styles.small}>{serverName(promise.delivered_absent_reason, lang)}</span>}
    </li>
  );
}
