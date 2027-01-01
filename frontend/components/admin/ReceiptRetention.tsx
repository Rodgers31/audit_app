import { Facts } from '@/components/admin/kit';
import { parseReceiptRetention } from '@/lib/admin/ingestion';

const SAID = {
  unverified: 'We can’t tell whether the files this read were kept.',
  missing_bytes: 'Some of the files it read were not kept. They need a look.',
  confirmed: 'Every file it read was kept, and we checked each one.',
  not_observed: 'It opened no files, so there were none to keep.',
} as const;

/** Whether we still have the files behind one read. A read can finish without its files being kept. */
export default function ReceiptRetention({ metadata }: { metadata: Record<string, unknown> }) {
  const value = parseReceiptRetention(metadata.receipt_retention);
  return (
    <section aria-label='The files it read'>
      <h3>The files it read</h3>
      <p role='status'>{SAID[value.state]}</p>
      {value.state !== 'unverified' && <div style={{ marginTop: 16 }}><Facts items={[
        { label: 'Files read', value: value.observed }, { label: 'Kept', value: value.retained },
        { label: 'Not kept', value: value.missing, wrong: value.missing > 0 },
        { label: 'Kept after another try', value: value.recovered }, { label: 'Tries again', value: value.retry_requests },
      ]} /></div>}
    </section>
  );
}
