'use client';

import { Box, Page, PageHeader, SourceLine, TextLink, type SourceProps } from '@/components/kit';
import { useLang } from '@/lib/i18n/LangProvider';
import { learnHome } from '@/lib/i18n/messages/learnHome';
import Link from 'next/link';
import { useEffect, type ReactNode } from 'react';
import styles from './learn.module.css';

export interface GuideStep {
  id: string;
  title: string;
  picture: ReactNode;
  figure?: string;
  caption?: string;
  text: readonly string[];
  link: { href: string; label: string };
  sources: readonly (SourceProps | ReactNode)[];
}

const isSource = (item: SourceProps | ReactNode): item is SourceProps => typeof item === 'object' && item !== null && 'publisher' in item;

/** A guide: every step on one page, each with its picture, its figure and where the figure comes from. */
export default function Guide({ title, line, steps, href, next, open }: {
  title: string;
  line: string;
  /** This guide's own address, for the line above the title */
  href: string;
  steps: readonly GuideStep[];
  next: { above: string; title: string; href: string };
  /** The step an older link asks for, such as ?step=financing */
  open?: string;
}) {
  const { lang } = useLang();
  useEffect(() => {
    if (open) document.getElementById(open)?.scrollIntoView({ block: 'start' });
  }, [open]);

  return (
    <Page header={<PageHeader title={title} line={line} crumbs={[{ label: lang === 'sw' ? 'Jifunze' : 'Learn', href: '/learn' }, { label: title, href: href }]} />}>
      {steps.map((step, at) => (
        <div key={step.id} className={styles.step}>
          <Box id={step.id} title={<><i className={styles.number}>{at + 1}</i>{step.title}</>}
            foot={<div className={styles.stepFoot}>
              <TextLink href={step.link.href}>{step.link.label}</TextLink>
              <div>{step.sources.map((source, index) => isSource(source) ? <SourceLine key={index} {...source} /> : <span key={index}>{source}</span>)}</div>
            </div>}>
            <div className={styles.stepBody}>
              <div>{step.picture}</div>
              <div>
                {step.figure && <div>
                  <p className={styles.figure}>{step.figure}</p>
                  <p className={styles.caption}>{step.caption}</p>
                </div>}
                {step.text.map(text => <p key={text}>{text}</p>)}
              </div>
            </div>
          </Box>
        </div>
      ))}
      <section className={styles.next}>
        <div><p>{next.above}</p><h2>{next.title}</h2></div>
        <Link href={next.href} aria-label={`${learnHome(lang, 'start')}: ${next.title}`}>{learnHome(lang, 'start')}</Link>
      </section>
    </Page>
  );
}
