'use client';

import { useEffect, useState } from 'react';
import { AdminTag, DoneMessage, Empty, LoadingShape, NoPicture, NoServer, NoticeBar, PostPicture } from '@/components/admin/kit';
import OwnPicture from '@/components/admin/pictures/OwnPicture';
import { Box, Button, ButtonLink, SourceLine, TextLink } from '@/components/kit';
import { decodePost, toSocialError } from '@/lib/api/social';
import { useSocialMutation } from '@/lib/hooks/useSocial';
import DropPost from './DropPost';
import { justDone, type Done } from './justDone';
import { dayOf, firstWords, PLATFORM, sourceOf, useToCheck, type Figure, type WaitingPost } from './posts';
import styles from './posts.module.css';
import { plainError } from './words';

function Card({ post, onDrop }: { post: WaitingPost; onDrop: () => void }) {
  const source = sourceOf(post), href = `/admin/posts/${post.id}`;
  return (
    <li className={styles.card}>
      {post.own_picture ? <div><OwnPicture id={post.own_picture} words={null} hidden wide /></div>
        : post.figure ? <div><PostPicture figure={post.figure} size={169} /></div>
          : <div className={styles.noPicture}><NoPicture size={169} /></div>}
      <div className={styles.cardWords}>
        <div className={styles.cardTitle}><h3>{post.title}</h3>{post.needs_a_figure && <AdminTag tone='amber'>Needs a figure</AdminTag>}</div>
        <p>{post.figure ? post.figure.sentence : firstWords(post.words)}</p>
        {post.needs_a_figure && <p className={styles.why}>It says a report is out, not what it found.</p>}
        <div className={styles.facts}>
          {post.platforms.map(platform => <span key={platform}>{PLATFORM[platform]}</span>)}
          <span>Written {dayOf(post.created_at)}</span>
          {source && <SourceLine {...source} />}
        </div>
        <div className={styles.buttons}>
          {post.needs_a_figure ? <ButtonLink href={href}>Add a figure</ButtonLink> : <ButtonLink kind='main' href={href}>Check it</ButtonLink>}
          <Button onClick={onDrop}>Drop it</Button>
        </div>
      </div>
    </li>
  );
}

const ideaHref = (figure: Figure) => `/admin/posts/new?figure=${encodeURIComponent(figure.key)}`;

function Ideas({ figures }: { figures: readonly Figure[] }) {
  return (
    <Box title='Ideas from the site' line='Figures already checked and on the site.' foot={<TextLink href='/admin/posts/new'>More ideas</TextLink>}>
      {figures.length ? (
        <ul className={styles.ideas}>
          {figures.map(figure => (
            <li key={figure.key}>
              <PostPicture figure={figure} size={94} />
              <div className={styles.ideaWords}>
                <b>{figure.sentence.replace(/\.$/, '')}</b>
                <SourceLine {...sourceOf({ figure, sources: [] })!} />
                <TextLink href={ideaHref(figure)}>Make a post<span className='sr-only'>: {figure.sentence}</span></TextLink>
              </div>
            </li>
          ))}
        </ul>
      ) : <p>We can’t read the site’s figures right now.</p>}
    </Box>
  );
}

/** What waits for a check, oldest first, and figures the next post could start from. */
export default function ToCheck() {
  const [page, setPage] = useState(1);
  const { data, error, refetch, isFetching } = useToCheck(page);
  const [dropping, setDropping] = useState<WaitingPost | null>(null);
  // What was done here, or on the post's own page a moment ago.
  const [done, setDone] = useState<Done | null>(null);
  useEffect(() => { const last = justDone.take(); if (last) setDone(last); }, []);
  const bringBack = useSocialMutation();
  // The last post on the last page was dropped.
  useEffect(() => { if (data && page > data.pages) setPage(data.pages); }, [data, page]);

  /** A dropped post goes back in the list. An approved one loses its approval and its time, and waits for a check again. */
  async function undo() {
    if (!done) return;
    const { id, version: expected_version, title } = done.post, path = `/posts/${encodeURIComponent(id)}`;
    try {
      if (done.undo === 'drop') await bringBack.run(`${path}/submit`, { expected_version }, decodePost, { postId: id });
      else await bringBack.run(path, { expected_version, title, for_check: true }, decodePost, { method: 'patch', postId: id });
      setDone(null);
    } catch { /* Shown in the message, and Undo tries again. */ }
  }
  if (!data) {
    return error
      ? <NoServer title='To check' unknown='what waits for you' onRetry={() => void refetch()} retrying={isFetching} />
      : <div key='loading' className={styles.columns}><LoadingShape title='To check' lines={9} /><LoadingShape title='Ideas from the site' lines={9} /></div>;
  }
  return <>
    {!data.posting_on && (
      <NoticeBar lead='Posting is off.' action={<ButtonLink href='/admin/settings'>Turn posting on</ButtonLink>}>You can still check and approve. Nothing goes out until you turn it on.</NoticeBar>
    )}
    {done && <DoneMessage onUndo={done.undo ? undo : undefined} undoing={bringBack.isPending}>{bringBack.error ? plainError(toSocialError(bringBack.error)) : done.said}</DoneMessage>}
    <div key='page' className={styles.columns}>
      <Box title={data.total ? `${data.total} to check` : 'To check'}
        foot={data.old_drafts > 0 && <><TextLink href='/admin/posts?view=old'>See {data.old_drafts} old {data.old_drafts === 1 ? 'draft' : 'drafts'}</TextLink><span className={styles.end}>Dropped, tests and replaced ones</span></>}>
        {data.total
          ? <ul className={styles.list}>{data.posts.map(post => <Card key={post.id} post={post} onDrop={() => { setDone(null); setDropping(post); }} />)}</ul>
          : <Empty action={<ButtonLink href='/admin/posts/new'>Write a post</ButtonLink>}>No posts are waiting.</Empty>}
        {data.pages > 1 && (
          <div className={styles.pages}>
            <Button disabled={page === 1 || isFetching} onClick={() => setPage(page - 1)}>Previous</Button>
            <span>Page {data.page} of {data.pages}</span>
            <Button disabled={page >= data.pages || isFetching} onClick={() => setPage(page + 1)}>Next</Button>
          </div>
        )}
      </Box>
      <Ideas figures={data.ideas} />
    </div>
    <DropPost post={dropping} onClose={() => setDropping(null)} onDropped={post => { setDropping(null); setDone({ post, said: 'Dropped.', undo: 'drop' }); }} />
  </>;
}
