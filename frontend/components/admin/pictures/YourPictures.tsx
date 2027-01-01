'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useDeferredValue, useState } from 'react';
import { Dialog, FilterChips, LoadingShape, NoServer, Row, Rows } from '@/components/admin/kit';
import { Button, TextLink } from '@/components/kit';
import { decodeMediaAsset, socialMediaApi, type MediaAsset, type PictureSpace } from '@/lib/api/socialMedia';
import { SocialApiError } from '@/lib/api/social';
import { mediaKeys, useMediaAccess, useMediaLibrary } from '@/lib/hooks/useSocialMedia';
import { useSocialMutation } from '@/lib/hooks/useSocial';
import { dayMonthYear } from '@/lib/admin/kenyaTime';
import OwnPicture from './OwnPicture';
import styles from './pictures.module.css';

/** "3.1 MB", and never "0 MB" for something that does take space. */
export const size = (bytes: number) => bytes === 0 ? '0 MB' : bytes < 100_000 ? 'under 0.1 MB' : `${Number((bytes / 1024 / 1024).toFixed(1))} MB`;

function One({ asset, onAsk }: { asset: MediaAsset; onAsk: (asset: MediaAsset) => void }) {
  const { actor, enabled } = useMediaAccess();
  const usage = useQuery({ queryKey: [...mediaKeys.root(actor), 'usage', asset.id, 1], queryFn: ({ signal }) => socialMediaApi.usage(asset.id, 1, signal), enabled, retry: false, staleTime: 30_000 });
  // A post keeps every version of itself, so one post can be listed many times.
  const posts = Array.from(new Map(usage.data?.references.map(item => [item.post_id, item.title])));
  const used = usage.error ? 'We can’t tell right now which posts use it.' : !usage.data ? 'Looking for posts that use it…'
    : !posts.length ? 'No post uses it yet' : <>Used by {posts.map(([id, title], i) => <span key={id}>{i > 0 && ', '}<TextLink href={`/admin/posts/${id}`}>{title}</TextLink></span>)}{usage.data.has_more && ' and more'}</>;
  return (
    <Row start={<OwnPicture id={asset.id} words={asset.default_alt_text} hidden />} title={asset.default_alt_text || asset.filename} note={<>{dayMonthYear(asset.created_at)}. {used}</>}>
      {usage.data?.archive_eligible && <Button onClick={() => onAsk(usage.data.asset)}>Put away</Button>}
    </Row>
  );
}

/** What uploads that stopped halfway left behind. They keep their space, so they are never hidden. */
function LeftBehind({ space }: { space: PictureSpace }) {
  if (!space.unfinished_total) return null;
  const many = space.unfinished_total !== 1;
  return (
    <div className={styles.after}>
      <p><b>{space.unfinished_total} {many ? 'uploads' : 'upload'} didn’t finish.</b> {many ? 'They still take' : 'It still takes'} {size(space.unfinished_bytes)}, until somebody clears {many ? 'them' : 'it'} by hand.</p>
      <ul>{space.unfinished.map(item => <li key={item.asset_id}>{item.filename}, {dayMonthYear(item.started_at)}. {item.text}</li>)}</ul>
    </div>
  );
}

const KINDS = [{ value: '', label: 'All' }, { value: 'image', label: 'Pictures' }, { value: 'video', label: 'Videos' }] as const;

export default function YourPictures({ space }: { space: PictureSpace | undefined }) {
  const { actor } = useMediaAccess(), client = useQueryClient(), command = useSocialMutation();
  const [page, setPage] = useState(1), [q, setQ] = useState(''), [kind, setKind] = useState<'' | 'image' | 'video'>('');
  const asked = useDeferredValue(q);
  const { data, error, refetch, isFetching } = useMediaLibrary(page, asked, kind, true);
  const [putting, setPutting] = useState<MediaAsset | null>(null);
  const searching = !!q || !!kind;

  async function putAway() {
    if (!putting || command.isPending) return;
    const before = putting;
    try {
      await command.run(`/media/assets/${encodeURIComponent(before.id)}/archive`, { expected_version: before.version, reason: 'Put away on the Pictures page' }, value => {
        const after = decodeMediaAsset(value);
        if (after.id !== before.id || after.state !== 'archived') throw new SocialApiError('INVALID_MEDIA_RESPONSE', 'We couldn’t tell if it was put away. Look again before you try once more.');
        return after;
      });
      setPutting(null);
      await client.invalidateQueries({ queryKey: mediaKeys.root(actor) });
    } catch { /* Its words show in the box that asked. */ }
  }

  if (!data) return error ? <NoServer unknown='which pictures you have added' onRetry={() => void refetch()} retrying={isFetching} /> : <LoadingShape lines={2} block={false} />;
  const left = space && <LeftBehind space={space} />;
  if (!data.total && !searching) return <><p className={styles.quiet}>You haven’t added any yet. Pictures you add show up here, with the posts that use them.</p>{left}</>;
  return (
    <>
      {(data.total > 6 || searching) && (
        <div className={styles.search}>
          <input type='search' value={q} placeholder='Search what they show' aria-label='Search your pictures' maxLength={100} onChange={event => { setQ(event.target.value); setPage(1); }} />
          <FilterChips label='Kind' items={KINDS} value={kind} onChange={next => { setKind(next); setPage(1); }} />
        </div>
      )}
      {data.assets.length ? <Rows label='Your pictures'>{data.assets.map(asset => <One key={asset.id} asset={asset} onAsk={next => { command.reset(); setPutting(next); }} />)}</Rows> : <p>Nothing matches that.</p>}
      {(page > 1 || data.has_more) && (
        <div className={styles.more}>
          <Button disabled={page === 1 || isFetching} onClick={() => setPage(page - 1)}>Newer</Button>
          <Button disabled={!data.has_more || isFetching} onClick={() => setPage(page + 1)}>Older</Button>
          <span className={styles.note}>{data.total} in all</span>
        </div>
      )}
      {left}
      <Dialog open={!!putting} title='Put this picture away?' onClose={() => setPutting(null)}
        actions={<><Button kind='main' disabled={command.isPending} onClick={() => void putAway()}>Put it away</Button><Button onClick={() => setPutting(null)}>Keep it</Button></>}>
        <p>It leaves this list and can’t be used in a new post. The file is kept, and it still takes its space.</p>
        {command.error && <p role='alert' className={styles.wrong}>{command.error.message}</p>}
      </Dialog>
    </>
  );
}
