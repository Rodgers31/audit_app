'use client';

import { notFound, useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { AdminPage, FilterChips, LoadingShape, NoServer } from '@/components/admin/kit';
import { Box, LinkButton } from '@/components/kit';
import { byChange, cellSaid, COUNTY_FIGURES, FIGURE_NAMES, reportPage, statusOf, useEveryCounty, useNewReport, type CountyFigure, type CountyLine, type EveryCounty } from '@/lib/admin/newReports';
import styles from '../../reports.module.css';

const SHORT = 8;

function Line({ line, what }: { line: CountyLine; what: CountyFigure }) {
  const cell = line.figures[what], [old, now] = cellSaid(what, cell);
  return (
    <tr role='row'>
      <th role='rowheader' scope='row'>{line.name}</th>
      <td role='cell'><span aria-hidden='true' className={styles.onPhone}>Now</span>{old}</td>
      <td role='cell' className={styles.new}><span aria-hidden='true' className={styles.onPhone}>New</span>{now}</td>
      {what !== 'money_score' && <td role='cell' className={styles.pageCell}>
        {cell.link && cell.page !== null && <a href={cell.link} target='_blank' rel='noopener noreferrer' aria-label={`Page ${cell.page}, ${line.name}, opens in a new tab`} className={styles.page}><span><i className={styles.onPhone}>Page </i>{cell.page}</span></a>}
      </td>}
    </tr>
  );
}

function Counties({ all }: { all: EveryCounty }) {
  const [what, setWhat] = useState<CountyFigure>('unpaid_bills');
  const [open, setOpen] = useState(false);
  const lines = byChange(all.counties, what);
  return <>
    <FilterChips label='Which figure' value={what} onChange={setWhat} items={COUNTY_FIGURES.map(value => ({ value, label: FIGURE_NAMES[value] }))} />
    <Box flush title={FIGURE_NAMES[what]} line='The biggest changes come first.'>
      <div className={styles.counties}>
        <table role='table' aria-label={`${FIGURE_NAMES[what]}, every county`} className={styles.table}>
          <thead role='rowgroup'><tr role='row'>
            <th role='columnheader' scope='col'>County</th><th role='columnheader' scope='col'>On the site now</th><th role='columnheader' scope='col'>In the new report</th>
            {what !== 'money_score' && <th role='columnheader' scope='col'>Page</th>}
          </tr></thead>
          <tbody role='rowgroup'>{(open ? lines : lines.slice(0, SHORT)).map(line => <Line key={line.county} line={line} what={what} />)}</tbody>
        </table>
        {lines.length > SHORT && <LinkButton className={styles.press} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? `Show the first ${SHORT}` : `Show all ${lines.length}`}</LinkButton>}
      </div>
    </Box>
  </>;
}

export default function Page() {
  const { report: id } = useParams<{ report: string }>();
  const router = useRouter(), report = useNewReport(id);
  // "Beside what readers see now" is only true of one they don't see yet.
  const ready = report.data?.kind === 'county' && report.data.state === 'ready', elsewhere = !!report.data && !ready;
  const counties = useEveryCounty(id, ready), error = report.error ?? counties.error, status = statusOf(error);
  useEffect(() => { if (elsewhere) router.replace(reportPage(id)); }, [elsewhere, id, router]);
  if (status === 404 || status === 422) notFound();
  const again = () => void (report.data ? counties : report).refetch();
  return (
    <AdminPage at='/admin/data/new-reports/[report]/counties' line={report.data && `${report.data.name}, beside what readers see now.`}
      crumbs={[{ label: 'Data', href: '/admin/data' }, { label: 'New reports', href: '/admin/data/new-reports' }, ...(report.data ? [{ label: report.data.name, href: reportPage(id) }] : [])]}>
      {counties.data ? <Counties all={counties.data} />
        : <Box caption='This page'>{error ? <NoServer unknown='what is in this report' onRetry={again} retrying={report.isFetching || counties.isFetching} /> : <LoadingShape lines={12} />}</Box>}
    </AdminPage>
  );
}
