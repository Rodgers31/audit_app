'use client';

import { Tick } from '@/components/admin/kit';
import { LinkButton, SourceLine, TextLink } from '@/components/kit';
import { reportHref } from '@/components/kit/format';
import type { Figure, Source } from './posts';
import styles from './posts.module.css';

const numbers = (words: string) => words.match(/\d(?:[\d,.]*\d)?/g) ?? [];
/** Do the words still say the figure's own numbers? After an edit they may not, and then the report page shown beside them would be proof of something else. */
export function stillSays(words: string, figure: Figure): boolean {
  const said = new Set(numbers(words));
  return numbers(figure.sentence).every(number => said.has(number));
}

/** The number lit up in the auditor's own sentence. */
function Quote({ quote, printed }: { quote: string; printed: string }) {
  const at = quote.indexOf(printed);
  return <blockquote>{at < 0 ? quote : <>{quote.slice(0, at)}<mark>{printed}</mark>{quote.slice(at + printed.length)}</>}</blockquote>;
}

/** The place in the report: the page, the table and the row the number is printed in. */
function ReportSlip({ figure }: { figure: Figure }) {
  const { proof, source } = figure;
  return (
    <div className={styles.slip}>
      <div className={styles.slipHead}><span>{source.label}</span>{source.page !== null && <span>{source.page}</span>}</div>
      {proof.table && <b className={styles.slipTable}>{proof.table}</b>}
      {proof.quote ? <Quote quote={proof.quote} printed={proof.printed} /> : <>
        <div className={styles.slipLines} aria-hidden='true'><i /><i /></div>
        <div className={styles.slipRow}><span>{proof.row}</span><b>{proof.printed}</b></div>
        <div className={styles.slipLines} aria-hidden='true'><i /><i /><i /></div>
      </>}
      {proof.unit && <small>{proof.unit}</small>}
    </div>
  );
}

/** The figure beside the report it is from, or the reports to open when we can't show the place. Then the one tick. */
export default function FigureCheck({ figure, words, sources, checked, onCheck, disabled, unread, onPick }: {
  figure: Figure | null;
  words: string;
  sources: readonly Source[];
  checked: boolean;
  onCheck: (checked: boolean) => void;
  disabled?: boolean;
  /** We could not ask which figure this is */
  unread?: boolean;
  /** Opens the list of figures. Left out when the words can't change any more. */
  onPick?: () => void;
}) {
  const shown = figure && stillSays(words, figure) ? figure : null;
  const reports = sources.flatMap(source => { const href = reportHref(source.url); return href ? [{ ...source, href }] : []; });
  return <>
    {shown ? (
      <div className={styles.proof}>
        <dl>
          <div><dt>In the post</dt><dd>{shown.proof.shown}</dd></div>
          <div><dt>In the report</dt><dd>{shown.proof.in_full ?? shown.proof.printed}</dd></div>
          <div className={styles.openPage}><TextLink newTab href={reportHref(shown.source.url, shown.source.page) ?? shown.source.url}>{shown.source.page === null ? 'Open the report' : `Open page ${shown.source.page}`}</TextLink></div>
        </dl>
        <ReportSlip figure={shown} />
      </div>
    ) : (
      <div className={styles.noProof}>
        <p>{figure ? `The words no longer say ${figure.proof.shown}, so check them in the report.`
          : unread ? 'We can’t look up the figure right now, so check it in the report.'
            : 'We can’t show you the place in the report for this one, so check it there.'}</p>
        {reports.map(source => <div key={source.url}><TextLink newTab href={source.href}>Open the report</TextLink><SourceLine publisher={source.publisher} /></div>)}
        {!reports.length && <p>It names no report. Add one under “More”, or pick a figure from the site.</p>}
        {onPick && <LinkButton onClick={onPick}>Pick a figure from the site</LinkButton>}
      </div>
    )}
    <div className={styles.tickRow}><Tick checked={checked} onChange={onCheck} disabled={disabled} note='You need to tick this before you can approve'>The figure matches the report</Tick></div>
  </>;
}
