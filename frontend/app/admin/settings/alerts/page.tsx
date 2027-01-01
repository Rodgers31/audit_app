'use client';

import { useState } from 'react';
import { AdminPage, LoadingShape, NoServer, NoticeBar, Switch, Tick } from '@/components/admin/kit';
import { Box, ButtonLink } from '@/components/kit';
import { ALERTS, useAlerts, type Choice } from '@/lib/admin/alerts';
import { zoneName } from '@/lib/admin/nights';
import styles from './alerts.module.css';

const OFF = {
  switched_off: 'Nothing is sent until they are turned on, on the server. Your choices are saved and will count then.',
  no_email: 'The server has no email settings yet. Your choices are saved and will count when it has.',
} as const;

export default function AlertsPage() {
  const { query, change } = useAlerts();
  const { data } = query;
  const [last, setLast] = useState<Choice | null>(null);
  const save = (choice: Choice, on: boolean) => { setLast(choice); change.mutate({ choice, on }); };
  /** What became of the last change, in the box it was made in. */
  const said = (mine: boolean) => (
    <span role='status' data-wrong={mine && change.isError ? '' : undefined} className={styles.said}>
      {!mine ? '' : change.isPending ? 'Saving…' : change.isError ? 'That wasn’t saved. Try again.' : change.isSuccess ? 'Saved' : ''}
    </span>
  );
  const elsewhere = !!data && zoneName(data.time_zone) !== zoneName();

  return (
    <AdminPage at='/admin/settings/alerts'>
      {query.isError && !data ? <NoServer title='Alerts' unknown='which emails you get' onRetry={() => void query.refetch()} retrying={query.isFetching} /> : <>
        {data?.off && <NoticeBar lead='Emails are off.'>{OFF[data.off]}</NoticeBar>}
        <div className={styles.grid}>
          <Box title='Alerts' meta={said(last !== null && last !== 'morning')}>
            {data ? <fieldset className={styles.ticks}>
              <legend>Email me when</legend>
              {ALERTS.map(alert => <Tick key={alert.choice} checked={data.choices[alert.choice]} note={'note' in alert ? alert.note : undefined} onChange={on => save(alert.choice, on)}>{alert.label}</Tick>)}
            </fieldset> : <div className={styles.shape}><LoadingShape lines={5} block={false} /></div>}
          </Box>
          <Box title='A note every morning' meta={said(last === 'morning')}>
            {data ? <>
              <div className={styles.morning}>
                <span>At 7:00 am{elsewhere ? `, ${zoneName(data.time_zone)}` : ''}, good news or bad</span>
                <Switch on={data.choices.morning} onChange={on => save('morning', on)} label='A note every morning' />
              </div>
              {data.note ? <div className={styles.note}>
                <p>From AuditGava, 7:00 am</p>
                <h3>{data.note.subject}</h3>
                {data.note.lines.map(line => <p key={line}>{line}</p>)}
                <ButtonLink kind='main' href='/admin'>Open the admin</ButtonLink>
              </div> : <p className={styles.noNote}>We can’t show the note right now.</p>}
            </> : <div className={styles.shape}><LoadingShape lines={4} /></div>}
          </Box>
        </div>
      </>}
    </AdminPage>
  );
}
