'use client';

import { useState } from 'react';
import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { useYears } from '@/components/YearsProvider';
import { countiesCsv } from '@/app/counties/countiesCsv';
import { Box, Button, ButtonLink, LinkButton, LoadingFigure, Page, PageHeader, TextLink } from '@/components/kit';
import { useKitWords } from '@/components/kit/useKitWords';
import { KRA_YEAR } from '@/data/pages/sources';
import { correctionsHref } from '@/lib/corrections/contracts';
import { countyFigures } from '@/lib/counties/figures';
import { fullDate, monthYear } from '@/lib/fiscal/say';
import { useLang } from '@/lib/i18n/LangProvider';
import { SOURCES_PAGE } from '@/lib/i18n/messages/sources';
import { usePageWords } from '@/lib/i18n/pageWords';
import {
  downloadQueries, newestAudit, newestBudget, newestCentralBank, newestPrices, newestTreasury, newestWorldBank, sourceQueries, type Newest,
} from './sourcesQueries';
import styles from './sources.module.css';

type Word = keyof typeof SOURCES_PAGE;
type Found = Newest | null | undefined;

interface Publisher {
  key: 'cob' | 'oag' | 'treasury' | 'cbk' | 'kra' | 'knbs' | 'worldBank';
  often: Word;
  /** Where the name goes when the answer gives no address of its own */
  home: string;
  /** `undefined` while it loads or when it did not */
  newest: Found;
  waiting: boolean;
  say: (newest: Newest) => string;
}

const read = <T,>(answer: UseQueryResult<T>, pick: (data: T) => Newest | null) => ({
  newest: answer.data === undefined ? undefined : pick(answer.data), waiting: answer.data === undefined && !answer.isError,
});

function usePublishers() {
  const { lang } = useLang();
  const word = usePageWords(SOURCES_PAGE);
  const periods = useQuery(sourceQueries.periods());
  const reports = useQuery(sourceQueries.reports());
  const debt = useQuery(sourceQueries.debt());
  const prices = useQuery(sourceQueries.prices());
  const loans = useQuery(sourceQueries.loans());
  const list: Publisher[] = [
    { key: 'cob', often: 'everyThreeMonths', home: 'https://cob.go.ke', ...read(periods, newestBudget),
      say: ({ date, months }) => word(months === 12 ? 'yearTo' : 'monthsTo', { count: months ?? '', date: fullDate(date, lang) }) },
    { key: 'oag', often: 'everyYear', home: 'https://oagkenya.go.ke', ...read(reports, newestAudit), say: ({ date }) => date },
    { key: 'treasury', often: 'everyMonth', home: 'https://www.treasury.go.ke', ...read(debt, newestTreasury), say: ({ date }) => fullDate(date, lang) },
    { key: 'cbk', often: 'everyMonth', home: 'https://www.centralbank.go.ke', ...read(debt, newestCentralBank), say: ({ date }) => monthYear(date, lang) },
    { key: 'kra', often: 'everyYear', home: KRA_YEAR.url, newest: { date: KRA_YEAR.year, href: KRA_YEAR.url }, waiting: false, say: ({ date }) => date },
    { key: 'knbs', often: 'everyMonth', home: 'https://www.knbs.or.ke', ...read(prices, newestPrices), say: ({ date }) => monthYear(date, lang) },
    { key: 'worldBank', often: 'everyYear', home: 'https://data.worldbank.org/country/kenya', ...read(loans, newestWorldBank), say: ({ date }) => date.slice(0, 4) },
  ];
  const failed = [periods, reports, debt, prices, loans].filter(answer => answer.isError && answer.data === undefined);
  return { list, failed: failed.length > 0, retrying: failed.some(answer => answer.isFetching), retry: () => failed.forEach(answer => void answer.refetch()) };
}

function DownloadData() {
  const word = usePageWords(SOURCES_PAGE);
  const client = useQueryClient();
  const years = useYears();
  const [state, setState] = useState<'ready' | 'busy' | 'failed'>('ready');
  async function download() {
    setState('busy');
    try {
      const [budget, verdicts, counts] = downloadQueries(years);
      const [money, said, found] = await Promise.all([client.fetchQuery(budget), client.fetchQuery(verdicts), client.fetchQuery(counts)]);
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob(['\uFEFF', countiesCsv(countyFigures(money, said, found, years.county_audit), money, years.county_audit)], { type: 'text/csv;charset=utf-8' }));
      link.download = `auditgava-counties-${years.county_spending}.csv`;
      link.click();
      URL.revokeObjectURL(link.href);
      setState('ready');
    } catch {
      setState('failed');
    }
  }
  return (
    <div className={styles.download}>
      <p role='status'>{state === 'failed' ? word('downloadFailed') : ''}</p>
      <Button kind='main' onClick={download} aria-disabled={state === 'busy' || undefined}>{word('download')}</Button>
    </div>
  );
}

const STEPS = [['read', 'readWhy'], ['check', 'checkWhy'], ['show', 'showWhy']] as const;

export default function SourcesPageClient() {
  const word = usePageWords(SOURCES_PAGE);
  const kit = useKitWords();
  const { list, failed, retrying, retry } = usePublishers();
  return (
    <Page header={<PageHeader title={word('title')} line={word('line')} />}>
      <Box id='publishers' title={word('newest')} foot={<>
        <p>{word('coverDate')}</p>
        {failed && <p role='alert'>{word('missingDates')} <LinkButton onClick={retry} disabled={retrying}>{kit('tryAgain')}</LinkButton></p>}
      </>}>
        <ul className={styles.shelf}>
          {list.map(({ key, often, home, newest, waiting, say }) => (
            <li key={key}>
              <div className={styles.cover} data-publisher={key}>
                <span aria-hidden='true'>{word(key)}</span>
                <b>{newest ? say(newest) : waiting ? <LoadingFigure width='8ch' /> : null}</b>
              </div>
              <div className={styles.about}>
                <h3><TextLink href={newest?.href ?? home}>{word(key)}</TextLink></h3>
                <p>{word(`${key}Gives`)}</p>
                <p>{word(often)}</p>
              </div>
            </li>
          ))}
        </ul>
      </Box>
      <Box id='how' title={word('how')} foot={<div className={styles.foot}>
        <div>
          <ButtonLink href={correctionsHref('/sources')}>{word('report')}</ButtonLink>
          <ButtonLink href='/corrections'>{word('corrections')}</ButtonLink>
        </div>
        <DownloadData />
      </div>}>
        <ol className={styles.steps}>
          {STEPS.map(([title, why]) => <li key={title}><h3>{word(title)}</h3><p>{word(why)}</p></li>)}
        </ol>
      </Box>
    </Page>
  );
}
