'use client';

import Link from 'next/link';
import styles from './home.module.css';
import { useHomeWords } from './useHomeWords';

const GUIDES = [
  { title: 'new1', says: 'new1Says', href: '/learn/auditor-general-guide' },
  { title: 'new2', says: 'new2Says', href: '/learn/budget-guide' },
  { title: 'new3', says: 'new3Says', href: '/learn/county-money-guide' },
] as const;

export default function NewToThis() {
  const { say } = useHomeWords();
  return (
    <section className={`${styles.low} ${styles.fresh}`} aria-labelledby='home-new'>
      <h2 id='home-new'>{say('newTitle')}</h2>
      <div className={styles.freshLinks}>{GUIDES.map(guide => <Link key={guide.href} href={guide.href}><b>{say(guide.title)}</b><span>{say(guide.says)}</span></Link>)}</div>
    </section>
  );
}
