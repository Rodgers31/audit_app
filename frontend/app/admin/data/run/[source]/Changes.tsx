import { useState } from 'react';
import { Box, Button } from '@/components/kit';
import { amount, type Change, type Run } from '@/lib/admin/runs';
import { number } from './shared';
import styles from './run.module.css';

const SHORT = 20;
const WHAT = { changed: null, added: 'new', gone: 'taken out' } as const;

/** Every figure that would change, old beside new. */
export function Changes({ run }: { run: Run }) {
  const [all, setAll] = useState(false);
  const { changes, changes_total: total } = run.result!, done = run.kind !== 'try';
  const rows = all ? changes : changes.slice(0, SHORT);
  const moved = (change: Change) => change.parts.filter(part => part.old !== part.new);
  return (
    <Box title={done ? 'What changed' : 'What would change'} line={done ? 'The figure before, and the figure now.' : 'The figure we have, and the new one.'} flush>
      <ul className={styles.changes}>
        {rows.map((change, i) => (
          <li key={i}>
            <div><b>{change.place}</b><span>{[change.what, change.period, WHAT[change.kind]].filter(Boolean).join(', ')}</span></div>
            <dl>{moved(change).map(part => (
              <div key={part.label}>
                <dt className={change.parts.length === 1 ? 'sr-only' : undefined}>{part.label}</dt>
                <dd>{change.kind !== 'added' && <span><span className='sr-only'>{done ? 'before ' : 'now '}</span>{amount(part.old, part.unit)}</span>}
                  {change.kind === 'changed' && <i aria-hidden='true'>→</i>}
                  {change.kind !== 'gone' && <b><span className='sr-only'>{done ? 'now ' : 'new '}</span>{amount(part.new, part.unit)}</b>}</dd>
              </div>
            ))}</dl>
          </li>
        ))}
      </ul>
      {(changes.length > SHORT || changes.length < total!) && (
        <div className={styles.more}>
          {changes.length > SHORT && <Button onClick={() => setAll(!all)} aria-expanded={all}>{all ? 'Show fewer' : `Show ${number(changes.length)}`}</Button>}
          {changes.length < total! && <span>{number(total)} in all. We list the first {number(changes.length)}.</span>}
        </div>
      )}
    </Box>
  );
}
