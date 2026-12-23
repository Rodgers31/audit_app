'use client';

import { useEffect, useState } from 'react';
import { FindingCard } from '@/components/kit';
import type { SharedSubject } from '@/lib/counties/subjects';
import { useSay } from '@/lib/counties/words';
import { COUNTY_COMPARE_WORDS } from '@/lib/i18n/messages/countyCompare';
import styles from './Compare.module.css';

const TURN_MS = 8000;
const ICONS = { pause: 'M6 5h4v14H6zM14 5h4v14h-4z', play: 'M7 4l13 8-13 8z', previous: 'M20 12H4M10 6l-6 6 6 6', next: 'M4 12h16M14 6l6 6-6 6' } as const;

/** One subject at a time, one finding from each county. It moves on by itself until the reader takes over. */
export default function Subjects({ subjects, names }: { subjects: readonly SharedSubject[]; names: readonly string[] }) {
  const say = useSay(COUNTY_COMPARE_WORDS);
  const [at, setAt] = useState(0);
  const [turning, setTurning] = useState(true);
  const [still, setStill] = useState(false);
  const many = subjects.length > 1;

  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) setTurning(false);
  }, []);
  useEffect(() => {
    if (!turning || still || !many) return;
    const timer = window.setInterval(() => { if (!document.hidden) setAt(now => (now + 1) % subjects.length); }, TURN_MS);
    return () => window.clearInterval(timer);
  }, [turning, still, many, subjects.length]);

  const pick = (next: number) => { setTurning(false); setAt((next + subjects.length) % subjects.length); };
  const button = (icon: keyof typeof ICONS, press: () => void) => (
    <button type='button' aria-label={say(icon)} onClick={press}>
      <svg width='18' height='18' viewBox='0 0 24 24' fill={icon === 'pause' || icon === 'play' ? 'currentColor' : 'none'} stroke='currentColor' strokeWidth={icon === 'pause' || icon === 'play' ? 0 : 2} aria-hidden='true'><path d={ICONS[icon]} /></svg>
    </button>
  );
  const three = names.length > 2;
  return (
    <div className={styles.subjects} onMouseEnter={() => setStill(true)} onMouseLeave={() => setStill(false)}
      onFocus={() => setStill(true)} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setStill(false); }}>
      <div className={styles.subjectsHead}>
        <div><h3>{say(three ? 'wroteThree' : 'wroteBoth')}</h3><p>{say(three ? 'sameSubjectThree' : 'sameSubject')}</p></div>
        {many && <div className={styles.turns}>
          {button(turning ? 'pause' : 'play', () => setTurning(!turning))}
          {button('previous', () => pick(at - 1))}
          {button('next', () => pick(at + 1))}
        </div>}
      </div>
      <div className={styles.chips}>{subjects.map(({ id }, i) => <button key={id} type='button' aria-pressed={i === at} onClick={() => pick(i)}>{say(id)}</button>)}</div>
      {/* Every pair holds its place, so the page doesn't jump when the subject changes. */}
      <div className={styles.turn}>{subjects.map(({ id, findings }, i) => (
        <div key={id} className={styles.columns} data-counties={names.length} data-stack='' data-hidden={i === at ? undefined : ''}>
          {findings.map((finding, place) => (
            <div key={finding.key} className={styles.column}>
              <p className={styles.whose}>{names[place]}</p>
              <FindingCard showYear finding={{ ...finding, office: say(/assembly/i.test(finding.office) ? 'assembly' : 'executive') }} />
            </div>
          ))}
        </div>
      ))}</div>
    </div>
  );
}
