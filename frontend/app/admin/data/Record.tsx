import GenerationOutcomes from '@/components/admin/social/GenerationOutcomes';
import ReceiptRetention from '@/components/admin/ReceiptRetention';
import { Facts } from '@/components/admin/kit';
import { KNBS_CHECK_STATUSES, KNBS_REVIEW_REASONS, type IngestionJob } from '@/lib/admin/ingestion';
import { clock } from '@/lib/admin/nights';
import { sourceLabel } from '@/lib/admin/sourceLabels';
import styles from './data.module.css';

const OUTCOMES: Record<string, string> = { completed: 'Finished', completed_with_errors: 'Finished, with errors', failed: 'Failed', running: 'Still going', pending: 'Not begun' };
const figures = (number: number) => number.toLocaleString('en-GB');

/** "26 December 2026, 9:14 pm" */
const when = (moment: string | null) => moment === null ? '—'
  : `${new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(moment))}, ${clock(moment)}`;

/** What one read left behind. The server has already taken out the error words and anything private. */
export function RecordDetails({ record }: { record: IngestionJob }) {
  const { knbsCheck: check, metadata } = record;
  const length = record.duration_seconds;
  return (
    <div className={styles.record}>
      <Facts items={[
        { label: 'How it ended', value: `${OUTCOMES[record.status] ?? record.status}${record.dry_run ? ', a trial run that saved nothing' : ''}`, wrong: record.status === 'failed' },
        { label: 'Started', value: when(record.started_at) },
        { label: 'Finished', value: when(record.finished_at) },
        { label: 'How long', value: length === null ? '—' : length < 60 ? `${Math.round(length)} seconds` : `${Math.floor(length / 60)} min ${Math.round(length % 60)} s` },
        { label: 'Figures read', value: figures(record.items_processed) },
        { label: 'New figures', value: figures(record.items_created) },
        { label: 'Changed figures', value: figures(record.items_updated) },
        { label: 'Errors', value: figures(record.error_count), wrong: record.error_count > 0 },
      ]} />
      {check && <section aria-label='The Economic Survey check'>
        <h3>The Economic Survey check</h3>
        <Facts items={[
          { label: 'Last checked', value: check.checkedAt === null ? 'No check was recorded' : when(check.checkedAt) },
          { label: 'What it found', value: KNBS_CHECK_STATUSES[check.status] },
          { label: 'Newest one we accepted', value: check.lastAccepted ? `${check.lastAccepted.reportYear} Economic Survey` : 'None yet' },
        ]} />
        {check.reviewReason && <p>{KNBS_REVIEW_REASONS[check.reviewReason]}</p>}
      </section>}
      <details>
        <summary>More from the record</summary>
        <div className={styles.more}>
          <ReceiptRetention metadata={metadata} />
          <GenerationOutcomes metadata={metadata} domain={record.domain} jobId={record.id} />
          {Object.keys(metadata).length > 0 && <pre>{JSON.stringify(metadata, null, 2)}</pre>}
        </div>
      </details>
    </div>
  );
}

/** Every read of one night, each closed until it is opened. */
export function Records({ records }: { records: readonly IngestionJob[] }) {
  return (
    <div className={styles.records}>
      {records.map(record => (
        <details key={record.id}>
          <summary>{sourceLabel(record.domain)}<span>{OUTCOMES[record.status] ?? record.status}</span></summary>
          <RecordDetails record={record} />
        </details>
      ))}
    </div>
  );
}
