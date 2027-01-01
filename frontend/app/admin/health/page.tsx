'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { AdminPage, Facts, Icon, LoadingShape, NoServer, StateMark } from '@/components/admin/kit';
import { Box, Button, ButtonLink } from '@/components/kit';
import { useAuth } from '@/lib/auth/AuthProvider';
import { askHealth, databaseLine, emailsLine, errorsLine, everythingLine, githubLine, healthKey, many, serverLine, useHealth, visitorsLine, websiteLine, type Health, type Told } from '@/lib/admin/health';
import { clock, nightDate } from '@/lib/admin/nights';
import { GITHUB_BILLING } from '@/lib/admin/overview';
import styles from './health.module.css';

const MARKS = { good: 'done', bad: 'failed', unsure: 'not_started' } as const;
const rows = (health: Health): { name: string; told: Told; open: string; href: string }[] => [
  { name: 'Website', told: websiteLine(health), open: 'Open', href: 'https://www.auditgava.com/' },
  { name: 'Server', told: serverLine(), open: 'Open Render', href: 'https://dashboard.render.com/web/srv-d6hr3t5m5p6s73bomqu0' },
  { name: 'Database', told: databaseLine(health), open: 'Open Supabase', href: 'https://supabase.com/dashboard' },
  { name: 'GitHub', told: githubLine(health), open: health.github?.state === 'locked' ? 'Open billing' : 'Open GitHub', href: health.github?.state === 'locked' ? GITHUB_BILLING : 'https://github.com/Rodgers31/audit_app/actions' },
  { name: 'Error log', told: errorsLine(health), open: 'Open Sentry', href: 'https://audit-gava.sentry.io/issues/' },
  { name: 'Visitors', told: visitorsLine(health), open: 'Open Vercel', href: 'https://vercel.com/rodgers31s-projects/audit_app' },
];

/** "just now", or the time it was read when that is a while ago. */
function checkedLine(health: Health, now: Date): string {
  if (!health.checked_at) return 'We are checking now.';
  const old = now.getTime() - Date.parse(health.checked_at);
  const when = old < 90_000 ? 'just now' : `at ${clock(health.checked_at)}${old > 86_400_000 ? ` on ${nightDate(health.checked_at)}` : ''}`;
  return `Checked ${when}. ${everythingLine(health)}`;
}

function Version({ health }: { health: Health }) {
  const { version, github } = health, waits = version.updates_waiting;
  return <Facts items={[
    { label: 'On the site since', value: version.since ? `${nightDate(version.since)}, ${clock(version.since)}` : version.state === 'not_connected' ? 'Not connected yet' : 'We can’t tell right now' },
    { label: 'Ready and waiting', value: waits === null ? 'We can’t tell right now' : waits ? many(waits, 'update') : 'Nothing' },
    ...(waits && github?.state === 'locked' ? [{ label: 'What holds it', value: 'GitHub is locked', wrong: true }] : []),
  ]} />;
}

export default function HealthPage() {
  const { data, isError, isFetching, refetch } = useHealth();
  const client = useQueryClient();
  const { user } = useAuth();
  const [looking, setLooking] = useState(false);
  async function again() {
    setLooking(true);
    await askHealth(true).then(found => client.setQueryData(healthKey(user?.id), found), () => refetch());
    setLooking(false);
  }
  const line = data ? checkedLine(data, new Date()) : isError ? 'We can’t tell right now.' : undefined;
  return (
    <AdminPage at='/admin/health' line={line} actions={<Button onClick={() => void again()} disabled={looking || isFetching || data?.checking}>Check again</Button>}>
      {isError && !data ? <NoServer title='Right now' unknown='if the site is OK' onRetry={() => void refetch()} retrying={isFetching} /> : (
        <div className={styles.grid}>
          <Box title='Right now'>
            {data ? <ul className={styles.rows}>{rows(data).map(({ name, told, open, href }) => (
              <li key={name}>
                <StateMark mark={MARKS[told.tone]} size={20} label='' />
                <b>{name}</b>
                <span className={styles.value} data-tone={told.tone}>{told.value}</span>
                <span className={styles.note}>{told.note}</span>
                <span className={styles.open}><ButtonLink href={href}>{open}{open === 'Open' && <span className='sr-only'> the website</span>}<Icon name='out' size={15} /></ButtonLink></span>
              </li>
            ))}</ul> : <div className={styles.shape}><LoadingShape lines={6} /></div>}
          </Box>
          <div className={styles.side}>
            <Box title='Version'>{data ? <Version health={data} /> : <div className={styles.versionShape}><LoadingShape lines={3} block={false} /></div>}</Box>
            <Box title='If something breaks'>
              <p className={styles.emails}>{data ? emailsLine(data) : ' '}</p>
              <div><ButtonLink href='/admin/settings/alerts'>Change alerts</ButtonLink></div>
            </Box>
          </div>
        </div>
      )}
    </AdminPage>
  );
}
