import Link from 'next/link';
import type { ReactNode } from 'react';
import PolicyContents from './PolicyContents';
import styles from './terms.module.css';

export interface PolicySection {
  id: string;
  label: string;
  body: ReactNode;
}

export default function PublishedPolicy({ title, subtitle, updated, archive, archived = false,
  summary, sections, related }: {
  title: string;
  subtitle: string;
  updated: { iso: string; label: string };
  archive: { href: string; dateLabel: string; currentHref: string; note?: string };
  archived?: boolean;
  summary: readonly string[];
  sections: readonly PolicySection[];
  related: { href: string; label: string };
}) {
  return (
    <div lang='en' className='bg-gov-sand pt-[var(--public-header-height)] text-neutral-text dark:bg-surface-sunken'>
      <div className={styles.layout}>
        <header className={styles.header}>
          <div className={styles.titleBand}>
            <h1 className='audit-figure text-audit-title uppercase'>
              {archived ? `${title} archive` : title}
            </h1>
            <p>{subtitle}</p>
          </div>
          <div className={styles.metadata}>
            <dl>
              <div><dt>Last updated</dt><dd><time dateTime={updated.iso}>{updated.label}</time></dd></div>
            </dl>
            {archived ? (
              <>
                <p>Archived version from <time dateTime={updated.iso}>{archive.dateLabel}</time>.</p>
                {archive.note && <p>{archive.note}</p>}
                <Link className={styles.link} href={archive.currentHref}>See the current {title}</Link>
              </>
            ) : (
              <Link className={styles.link} href={archive.href}>
                View the {archive.dateLabel} copy <span aria-hidden='true'>›</span>
              </Link>
            )}
          </div>
        </header>

        <div className={styles.intro}>
          <section aria-labelledby='policy-summary' className={styles.summary}>
            <h2 id='policy-summary'>The short version</h2>
            <ul>{summary.map((line) => <li key={line}>{line}</li>)}</ul>
            <p>Read the full {title} below for details.</p>
          </section>
        </div>

        <PolicyContents title='Contents' sections={sections.map(({ id, label }) => ({ id, label }))} />
        <article aria-labelledby='policy-full-text' className={styles.article}>
          <h2 id='policy-full-text' className='sr-only'>Full {title}</h2>
          {sections.map(({ id, label, body }) => (
            <section key={id} aria-labelledby={id}>
              <h3 id={id} tabIndex={-1}>{label}</h3>
              {body}
            </section>
          ))}
          <div className={styles.related}>
            <Link href='/about' className={styles.link}>About</Link>
            <Link href={related.href} className={styles.link}>{related.label}</Link>
          </div>
        </article>
      </div>
    </div>
  );
}
