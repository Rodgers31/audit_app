'use client';

import { useState } from 'react';
import { DoneMessage, Empty, LoadingShape, NoServer } from '@/components/admin/kit';
import PostedPost from '@/components/admin/posting/PostedPost';
import styles from '@/components/admin/posting/posting.module.css';
import { Box, Button, ButtonLink } from '@/components/kit';
import { kenyaDate, monthOf } from '@/lib/admin/kenyaTime';
import { useWaiting } from '@/lib/admin/waiting';
import type { PostedPost as Post } from '@/lib/api/postPlan';
import { usePosted } from '@/lib/hooks/usePostPlan';

function Nothing({ on }: { on: boolean }) {
  const { data } = useWaiting();
  const count = data?.posts_to_check?.count;
  return (
    <Box caption='Posted'>
      <div className={styles.nothing}>
        <Empty heading='Nothing has been posted yet' action={
          <div className={styles.buttons}>
            {count === 0 ? <ButtonLink kind='main' href='/admin/posts/new'>Write a post</ButtonLink> : <ButtonLink kind='main' href='/admin/posts'>{count ? `See the ${count} to check` : 'See what to check'}</ButtonLink>}
            {!on && <ButtonLink href='/admin/settings'>Turn posting on</ButtonLink>}
          </div>}>
          {on ? 'Approve a post.' : 'Approve a post and turn posting on.'} What people do with it shows up here: how many saw it, liked it and came to the site.
        </Empty>
      </div>
    </Box>
  );
}

/** The most readers from Facebook. A post whose readers we can't tell is left out, never counted as 0. */
function Readers({ posts }: { posts: readonly Post[] }) {
  const known = posts.flatMap(post => { const place = post.places.find(one => one.platform === 'facebook' && one.came_over !== null); return place ? [{ post, came: place.came_over! }] : []; })
    .sort((a, b) => b.came - a.came).slice(0, 5);
  const most = Math.max(1, ...known.map(({ came }) => came));
  return (
    <Box title='Brought the most readers' line='People who came to the site from Facebook. Instagram posts can’t carry a link.'>
      {known.length ? <ul className={styles.readers}>{known.map(({ post, came }) => <li key={post.post_id}><span>{post.title}</span><b>{new Intl.NumberFormat('en-GB').format(came)}</b><i aria-hidden='true'><i style={{ width: `${(came / most) * 100}%` }} /></i></li>)}</ul>
        : <p>We can’t tell yet. Nothing counts who comes from a post.</p>}
    </Box>
  );
}

export default function PostedPage() {
  const { data, error, refetch, isFetching, hasNextPage, fetchNextPage, isFetchingNextPage } = usePosted();
  const [done, setDone] = useState<string | null>(null);
  if (!data) return <Box caption='Posted'>{error ? <NoServer unknown='what went out' onRetry={() => void refetch()} retrying={isFetching} /> : <div className={styles.nothing}><LoadingShape lines={4} /></div>}</Box>;
  const posts = data.pages.flatMap(page => page.posts).filter((post, i, all) => all.findIndex(other => other.post_id === post.post_id) === i);
  if (!posts.length) return <Nothing on={data.pages[0].on} />;
  const thisYear = kenyaDate(new Date()).slice(0, 4);
  const monthIn = (post: Post) => kenyaDate(post.at).slice(0, 7);
  const months = posts.map(monthIn).filter((month, i, all) => all.indexOf(month) === i);
  return (
    <div className={styles.results}>
      <div>
        {months.map(month => (
          <Box key={month} title={monthOf(`${month}-01T12:00:00Z`, !month.startsWith(thisYear))}><ul className={styles.postedList}>{posts.filter(post => monthIn(post) === month).map(post => <PostedPost key={post.post_id} post={post} onDone={setDone} />)}</ul></Box>
        ))}
        {done && <DoneMessage>{done}</DoneMessage>}
        {hasNextPage && <div><Button disabled={isFetchingNextPage} onClick={() => void fetchNextPage()}>Show older posts</Button></div>}
        {error && <p role='alert'>We couldn’t read any more just now.</p>}
      </div>
      <div><Readers posts={posts} /></div>
    </div>
  );
}
