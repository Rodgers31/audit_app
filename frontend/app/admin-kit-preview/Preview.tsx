'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import AdminNav from '@/components/admin/AdminNav';
import admin from '@/components/admin/admin.module.css';
import {
  AdminTag, Badge, DangerButton, Dialog, DoneMessage, Empty, Facts, FilterChips, Icon, LoadingShape, MarkKey, NightBars, NightSlip,
  NoPicture, NoServer, NotAnAdmin, NoticeBar, PostPicture, Row, RowNumber, Rows, SignedOut, SomeoneChanged, StateMark, Switch, Tick, type Mark,
} from '@/components/admin/kit';
import { Box, Button, ButtonLink, Page, PageHeader, TextLink } from '@/components/kit';
import { useAuth } from '@/lib/auth/AuthProvider';
import { FIGURES, NIGHTS, WAITING, sampleNight } from './samples';
import styles from './preview.module.css';

const nothing = () => {};
const MARKS: Mark[] = ['done', 'late', 'failed', 'not_started'];
const PICTURES = [['big', 'Big number'], ['note', 'Torn note'], ['receipt', 'Receipt'], ['stamp', 'Stamp'], ['bar', 'Bar']] as const;

const Part = ({ name, children }: { name: string; children: ReactNode }) => <section data-part={name} className={styles.part}><h2>{name}</h2>{children}</section>;

/** A dialog's inside, shown in the page so every one can be seen at once. */
const Shown = ({ title, children, actions }: { title: string; children: ReactNode; actions: ReactNode }) =>
  <Box title={title}><div className={styles.stack}>{children}<div className={styles.actions}>{actions}</div></div></Box>;

export default function Preview() {
  const { user } = useAuth();
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } }));
  client.setQueryData(['admin', 'waiting', user?.id], WAITING);
  const [on, setOn] = useState(true);
  const [ticked, setTicked] = useState(true);
  const [chip, setChip] = useState<'newest' | 'counties' | 'audits'>('newest');
  const [open, setOpen] = useState(false);
  return (
    <QueryClientProvider client={client}>
      <div className={`${admin.adminViewport} ${styles.only}`}>
        <AdminNav />
        <Page header={<PageHeader title='Messages and states' line='The same few shapes on every admin page.' actions={<ButtonLink kind='main' href='#states'>Write a post</ButtonLink>} />}>
          <Part name='Night'>
            <div className={styles.night}>
              <Box title='Last night’s load' meta='Central time'>
                <div className={styles.stack}>
                  <NightSlip title='Night of 31 December' stamp={{ text: 'Didn’t start', tone: 'bad' }} total={{ label: 'Pages', value: 'not touched' }}
                    lines={[{ label: 'Due to start', value: '8:00 pm' }, { label: 'Started', value: 'no', wrong: true }, { label: 'Sources loaded', value: '0 of 15' }, { label: 'Checks', value: 'not run' }]} />
                  <NightBars nights={NIGHTS} href={night => `#${night.night}`} timeZone='America/Chicago' />
                  <NightBars timeZone='America/Chicago' nights={[sampleNight('2027-01-03', 0, { state: 'due' }), sampleNight('2027-01-02', 6, { state: 'running' }), sampleNight('2027-01-01', 0)]} />
                </div>
              </Box>
              <Box title='Waiting for you'>
                <Rows label='Waiting for you'>
                  <Row start={<RowNumber value={1} tone='wrong' />} title='GitHub bill to fix' note='It is stopping the nightly load'><Button>Open</Button></Row>
                  <Row start={<RowNumber value={3} />} title='Posts to check' note='The oldest has waited since 1 November'><Button>Check</Button></Row>
                  <Row start={<RowNumber value={0} tone='quiet' />} title='Mistakes reported' note='Readers can’t report any yet. It is switched off'><Button>Open</Button></Row>
                  <Row start={<RowNumber value={null} tone='quiet' />} title='Findings held back' note='We can’t tell right now' />
                </Rows>
              </Box>
            </div>
          </Part>
          <Part name='Rows'>
            <div className={styles.grid}>
              <Box title='Accounts' line='Each has its own switch. The main switch above stops them all.'>
                <Rows>
                  <Row title='Facebook' note='AuditGava page. Last checked 3 November'><AdminTag tone='green'>Connected</AdminTag><Button>Check it</Button><Switch on={false} onChange={nothing} label='Facebook' /></Row>
                  <Row title='Threads' note='Ready to connect when you want it'><AdminTag>Not connected</AdminTag><Button>Connect</Button></Row>
                  {MARKS.map((mark, i) => <Row key={mark} start={<StateMark mark={mark} />} title={`Source ${i + 1}`} note='A note under the name' tag={<AdminTag tone={(['green', 'amber', 'red', 'black'] as const)[i]}>A tag</AdminTag>} />)}
                </Rows>
              </Box>
              <Box title='Labels and values' foot={<MarkKey />}>
                <Facts items={[{ label: 'Due to start', value: '8:00 pm' }, { label: 'Started', value: 'No', wrong: true }, { label: 'Newest report', value: <TextLink href='#rows'>Table 2.10</TextLink> }]} />
              </Box>
            </div>
          </Part>
          <Part name='Controls'>
            <Box title='Controls'>
              <div className={styles.stack}>
                <NoticeBar lead='Posting is off.' action={<Button>Turn posting on</Button>}>You can still check and approve. Nothing goes out until you turn it on.</NoticeBar>
                <div className={styles.line}><Switch on={on} onChange={setOn} label='Posting' /><Switch on={false} onChange={nothing} label='Instagram' off='Connect it first.' /><Switch on onChange={nothing} label='Saving' busy /></div>
                <div className={styles.line}><Button kind='main'>Main</Button><Button>Other</Button><DangerButton>Drop it</DangerButton><Button disabled>Off</Button><Badge count={3} what='to check' /><Badge count={120} what='to check' /><Icon name='out' /><Icon name='next' /></div>
                <FilterChips label='Kind' value={chip} onChange={setChip} items={[{ value: 'newest', label: 'Newest' }, { value: 'counties', label: 'Counties' }, { value: 'audits', label: 'Audits' }]} />
                <div><Tick checked={ticked} onChange={setTicked}>It doesn’t say anything new</Tick><Tick checked={!ticked} onChange={value => setTicked(!value)} note='A note under it'>The figure is wrong</Tick><Tick checked={false} onChange={nothing} disabled>Can’t be ticked</Tick></div>
                <div><Button onClick={() => setOpen(true)}>Open the dialog</Button></div>
              </div>
            </Box>
            <Dialog open={open} onClose={() => setOpen(false)} title='Turn posting on?' actions={<><Button kind='main' onClick={() => setOpen(false)}>Turn it on</Button><Button onClick={() => setOpen(false)}>Not now</Button></>}>
              <p>1 approved post goes out to Facebook and Instagram right away: Nairobi’s unpaid bills.</p>
            </Dialog>
          </Part>
          <Part name='Pictures'>
            <Box title='Make one'>
              <ul className={styles.pictures}>{PICTURES.map(([style, name]) => <li key={style}><PostPicture figure={FIGURES[style]} /><b>{name}</b></li>)}</ul>
            </Box>
            <Box title='At 130 and at 94'>
              <div className={styles.line}>{PICTURES.map(([style]) => <div key={style} style={{ width: 130 }}><PostPicture figure={FIGURES[style]} /></div>)}<div style={{ width: 130 }}><NoPicture /></div></div>
              <div className={styles.line}>{PICTURES.map(([style]) => <div key={style} style={{ width: 94 }}><PostPicture figure={FIGURES[style]} /></div>)}</div>
            </Box>
          </Part>
          <Part name='States'>
            <div id='states' className={styles.three}>
              <Shown title='Why drop it?' actions={<><DangerButton>Drop it</DangerButton><Button>Keep it</Button></>}><div><Tick checked onChange={nothing}>It doesn’t say anything new</Tick><Tick checked={false} onChange={nothing}>The figure is wrong</Tick></div></Shown>
              <LoadingShape title='Last night’s load' />
              <NoServer title='Last night’s load' unknown='how last night went' onRetry={nothing} />
              <Empty title='To check' action={<Button>Write a post</Button>}>No posts are waiting.</Empty>
              <NotAnAdmin onSwitch={nothing} />
              <SignedOut onSignIn={nothing} />
              <SomeoneChanged time='9:42 am' onSeeBoth={nothing} onUseTheirs={nothing} />
            </div>
            <DoneMessage onUndo={nothing}>Approved. It goes out Tuesday at 6:00 pm in Kenya.</DoneMessage>
          </Part>
          {PICTURES.map(([style]) => <div key={style} data-big={style} className={styles.big}><PostPicture figure={FIGURES[style]} /></div>)}
        </Page>
      </div>
    </QueryClientProvider>
  );
}
