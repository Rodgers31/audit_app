import type { ReactNode } from 'react';
import { Box, ButtonLink, Page, PageHeader, TextLink } from '@/components/kit';
import PolicyContents from './PolicyContents';
import styles from './policy.module.css';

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
    <div lang='en'>
      <Page header={<PageHeader title={archived ? `${title} archive` : title} line={subtitle}
        actions={archived
          ? <ButtonLink href={archive.currentHref}>See the current {title}</ButtonLink>
          : <ButtonLink href={archive.href}>View the {archive.dateLabel} copy</ButtonLink>} />}>
        <div className={styles.layout}>
          <PolicyContents title='Contents' className={styles.contents} sections={sections.map(({ id, label }) => ({ id, label }))} />
          <div className={styles.words}>
            {/* Outside the short version, so an archived copy keeps exactly the words it had. */}
            <div className={styles.dated}>
              <p>Last updated <time dateTime={updated.iso}>{updated.label}</time></p>
              {archived && <p>Archived version from <time dateTime={updated.iso}>{archive.dateLabel}</time>.</p>}
              {archived && archive.note && <p>{archive.note}</p>}
            </div>
            <Box id='policy-summary' title='The short version' foot={<p>Read the full {title} below for details.</p>}>
              <ul>{summary.map(line => <li key={line}>{line}</li>)}</ul>
            </Box>
            <article aria-labelledby='policy-full-text' className={styles.article}>
              <h2 id='policy-full-text' className='sr-only'>Full {title}</h2>
              {sections.map(({ id, label, body }) => (
                <section key={id} aria-labelledby={id}>
                  <h3 id={id} tabIndex={-1}>{label}</h3>
                  {body}
                </section>
              ))}
              <div className={styles.related}>
                <TextLink href='/about'>About</TextLink>
                <TextLink href={related.href}>{related.label}</TextLink>
              </div>
            </article>
          </div>
        </div>
      </Page>
    </div>
  );
}
