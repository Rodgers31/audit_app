'use client';

import { squarify } from '@/components/kit/geometry';
import { COUNTY_SHARES } from '@/data/learnFigures';
import { useLang } from '@/lib/i18n/LangProvider';
import { COUNTY_GUIDE } from '@/lib/i18n/messages/countyMoneyGuide';
import styles from './learn.module.css';

const MONTHS = {
  en: ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar'],
  sw: ['Jul', 'Ago', 'Sep', 'Okt', 'Nov', 'Des', 'Jan', 'Feb', 'Mac'],
};

/** Eight years in the job, and the ninth crossed out. */
export function EightYears({ label }: { label: string }) {
  return (
    <div role='img' aria-label={label} className={styles.nine}>
      {Array.from({ length: 8 }, (_, year) => <i key={year}>{year + 1}</i>)}
      <s><svg viewBox='0 0 14 14' aria-hidden='true'><path d='M1 1l12 12M13 1L1 13' stroke='currentColor' strokeWidth='1.6' /></svg></s>
    </div>
  );
}

/** July to March on a wall calendar, with the months that count filled in. */
export function Months({ label, who }: { label: string; who: 'auditor' | 'leaders' }) {
  const { lang } = useLang();
  return (
    <div role='img' aria-label={label} className={styles.nine}>
      {MONTHS[lang === 'sw' ? 'sw' : 'en'].map((month, at) => (
        <b key={month} data-on={(at < 6) === (who === 'auditor') ? who : undefined}>{month}</b>
      ))}
    </div>
  );
}

const billions = (kes: number) => (kes / 1e9).toFixed(1);
const SHARES = COUNTY_SHARES.map(({ name, value }) => ({ name, value }));

/** The two lines a name breaks over when it is too wide for its box. */
function lines(name: string, width: number) {
  const room = (text: string) => text.length * 5.85 <= width - 10;
  if (room(name)) return [name];
  const words = name.split(' ');
  return words.length === 2 && words.every(room) ? words : null;
}

function Blocks({ width, height, named, className }: { width: number; height: number; named: number; className: string }) {
  const { lang } = useLang();
  return (
    <svg viewBox={`0 0 ${width} ${height}`} aria-hidden='true' focusable='false' className={className}>
      {squarify(SHARES, 0, 0, width, height).map(({ item, x, y, width: w, height: h }, at) => {
        const name = at < named ? lines(item.name, w) : null;
        // A name that only just fits starts nearer the edge and is set a little smaller.
        const tight = name?.some(line => line.length * 7.1 > w - 10);
        const left = (x + (tight ? 4 : 7)).toFixed(1);
        return (
          <g key={item.name} data-most={at === 0 ? '' : undefined}>
            <rect x={(x + 1).toFixed(1)} y={(y + 1).toFixed(1)} width={(w - 2).toFixed(1)} height={(h - 2).toFixed(1)} rx='2' />
            {name && h > 22 + name.length * 16 && <>
              {name.map((line, row) => <text key={line} data-tight={tight || undefined} x={left} y={(y + 18 + row * 15).toFixed(1)}>{line}</text>)}
              <text data-amount='' x={left} y={(y + 19 + name.length * 15).toFixed(1)}>{COUNTY_GUIDE.billions[lang].replace('{amount}', billions(item.value))}</text>
            </>}
          </g>
        );
      })}
    </svg>
  );
}

/** Each county's share of national taxes, drawn to size. */
export function CountyShares() {
  const { lang } = useLang();
  return (
    <figure className={styles.shares}>
      <figcaption className='sr-only'>
        {COUNTY_GUIDE.splitPicture[lang]}
        <ul>{SHARES.map(({ name, value }) => <li key={name}>{name}, {billions(value)}</li>)}</ul>
      </figcaption>
      <Blocks width={700} height={420} named={47} className={styles.wideOnly} />
      <Blocks width={326} height={400} named={12} className={styles.phoneOnly} />
    </figure>
  );
}
