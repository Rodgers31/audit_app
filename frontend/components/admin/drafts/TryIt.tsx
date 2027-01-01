'use client';

import { useState } from 'react';
import { AdminTag } from '@/components/admin/kit';
import PostThumb from '@/components/admin/posting/PostThumb';
import { Box, Button, LinkButton, Picker, SourceLine } from '@/components/kit';
import { useTryIt } from '@/lib/hooks/useDrafts';
import styles from './drafts.module.css';

/** What a source would write today. It reads, and saves nothing. */
export default function TryIt({ sources, more, onMore }: { sources: readonly { key: string; name: string }[]; more: boolean; onMore: () => void }) {
  const [asked, setAsked] = useState<string | null>(null);
  const source = asked ?? sources[0]?.key ?? '';
  const { mutate, data, isPending, error, reset } = useTryIt();
  return (
    <Box title='Try it' foot={<LinkButton aria-expanded={more} onClick={onMore}>See what it would have approved on its own</LinkButton>}>
      <div className={styles.try}>
        <div>
          <p>Pick a source to see what it would write today. Nothing is saved.</p>
          <div className={styles.pick}>
            <Picker label='Source' value={source} options={sources.map(one => ({ value: one.key, label: one.name }))} onChange={next => { reset(); setAsked(next); }} />
            <Button kind='main' disabled={isPending || !source} onClick={() => mutate(source)}>{isPending ? 'Reading…' : 'Show me'}</Button>
          </div>
        </div>
        <div aria-live='polite' className={styles.tried}>
          {error ? <p>We can’t tell right now what it would write. Try again in a minute.</p>
            : data && !data.found ? <p>It would write nothing today. {data.why}</p>
              : data?.proof && <>
                <PostThumb assetId={null} figure={data.figure} size={130} />
                <div>
                  <p className={styles.words}>{data.words}</p>
                  <p><SourceLine publisher={data.proof.label} page={data.proof.page} href={data.proof.url} /></p>
                  <AdminTag tone='amber'>Would wait for you</AdminTag>
                </div>
              </>}
        </div>
      </div>
    </Box>
  );
}
