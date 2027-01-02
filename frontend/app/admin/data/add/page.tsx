'use client';

import { useEffect, useState } from 'react';
import { AdminPage, LoadingShape, NoServer } from '@/components/admin/kit';
import { Box } from '@/components/kit';
import { useReports, type AddedFile } from '@/lib/admin/reports';
import { AddOne } from './AddOne';
import { Checked, Example } from './Checked';
import { WaitingFor } from './WaitingFor';
import styles from './add.module.css';

/** Added, and not on the site yet for every source that takes it. */
const goesOn = (file: AddedFile) => file.state === 'here' && !file.wanted && file.uses.some(use => use.ready && !use.loaded) && !(file.uses.some(use => use.loaded) && !file.run);

export default function Page() {
  const { data, error, isFetching, refetch } = useReports();
  const [mine, setMine] = useState<string | null>(null);
  /** Just added in this tab, so the check starts by itself */
  const [begin, setBegin] = useState<string | null>(null);
  const [gone, setGone] = useState(false);
  const file = data && (data.files.find(one => one.id === mine && one.state === 'here') ?? data.files.find(goesOn));
  const id = file?.id ?? null;
  // It stays in view when its figures are on the site, also for somebody who came back to it.
  useEffect(() => { if (id) { setMine(id); setGone(false); } }, [id]);
  return (
    <AdminPage at='/admin/data/add'>
      {data ? <>
        <div className={styles.twoBoxes}>
          <WaitingFor waiting={data.waiting} />
          <AddOne reports={data} onAdded={added => { setMine(added.id); setBegin(added.run ? null : added.id); }} />
        </div>
        {file ? <Checked key={file.id} file={file} begin={begin === file.id} onGone={() => { setMine(null); setGone(true); }} /> : <Example gone={gone} />}
      </> : (
        <Box caption='This page'>
          {error ? <NoServer unknown='which reports we are waiting for' onRetry={() => void refetch()} retrying={isFetching} /> : <LoadingShape lines={12} />}
        </Box>
      )}
    </AdminPage>
  );
}
