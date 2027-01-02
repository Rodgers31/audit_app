import { AdminTag, Empty, Row, Rows } from '@/components/admin/kit';
import { Box } from '@/components/kit';
import { partSaid, type WaitedFor } from '@/lib/admin/reports';
import { publisherOf } from '@/lib/admin/sources';
import { sourceLabel } from '@/lib/admin/sourceLabels';
import { Out } from '../parts';
import styles from './add.module.css';

const capital = (words: string) => words[0].toUpperCase() + words.slice(1);

/** Said of the files a fix waits for, and only while it still waits. */
function why(waiting: readonly WaitedFor[]): string | undefined {
  const files = waiting.filter(one => one.wanted), missing = files.filter(one => !one.have).length;
  if (!missing) return files.length ? 'We have both files the fix for national spending needs.' : undefined;
  if (missing < files.length) return 'A fix for national spending is ready and needs one more.';
  return `A fix for national spending is ready and needs ${waiting.length > files.length ? 'the first two' : 'these two'}.`;
}

export function WaitingFor({ waiting }: { waiting: readonly WaitedFor[] }) {
  return (
    <Box title='Reports we’re waiting for' line={why(waiting)}>
      {waiting.length ? (
        <div className={styles.waiting}><Rows>
          {waiting.map(one => one.source === null ? (
            <Row key={one.wanted} title={`National report, ${one.year}`} note={`Controller of Budget. ${capital(partSaid(one.part!))}`}>
              {one.have ? <AdminTag tone='green'>We have it</AdminTag> : <Out href={one.page}>Open their page</Out>}
            </Row>
          ) : (
            <Row key={one.source} title={sourceLabel(one.source)}
              note={`${publisherOf(one.source)}. It missed ${one.missed} of the last seven nights.${one.ready ? '' : ' We can’t take a file for it yet.'}`}>
              <Out href={one.page}>Open their page</Out>
            </Row>
          ))}
        </Rows></div>
      ) : <Empty heading='None right now' />}
    </Box>
  );
}
