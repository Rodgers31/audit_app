'use client';

import Link from 'next/link';
import { useSyncExternalStore } from 'react';
import { Icon, LoadingShape } from '@/components/admin/kit';
import { dayMonth, kenyaClock, kenyaDate, shortWhen } from '@/lib/admin/kenyaTime';
import type { PlannedPost } from '@/lib/api/postPlan';
import PostThumb from './PostThumb';
import styles from './posting.module.css';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const PHONE = '(max-width: 700px)';
const watch = (change: () => void) => { const query = window.matchMedia?.(PHONE); query?.addEventListener('change', change); return () => query?.removeEventListener('change', change); };
/** One view at a time, so a picture nobody sees is never asked for. */
const usePhone = () => useSyncExternalStore(watch, () => !!window.matchMedia?.(PHONE).matches, () => false);

const MARK: Record<PlannedPost['state'], string> = { waiting: 'Waits', in_line: '', out: 'Went out', not_out: 'Didn’t go out' };
const mayChange = (post: PlannedPost) => post.state === 'waiting' || post.state === 'in_line';

/** Opens the post's time and the way to take it back. One that is done opens on its own page. */
export function PostButton({ post, onOpen, className, children }: { post: PlannedPost; onOpen: (post: PlannedPost) => void; className?: string; children: React.ReactNode }) {
  return mayChange(post)
    ? <button type='button' className={className} data-state={post.state} onClick={() => onOpen(post)}>{children}</button>
    : <Link href={`/admin/posts/${post.post_id}`} className={className} data-state={post.state}>{children}</Link>;
}

function Month({ month, posts, today, onOpen }: { month: string; posts: readonly PlannedPost[]; today: string; onOpen: (post: PlannedPost) => void }) {
  const [year, number] = month.split('-').map(Number);
  const first = (new Date(Date.UTC(year, number - 1, 1)).getUTCDay() + 6) % 7, days = new Date(Date.UTC(year, number, 0)).getUTCDate();
  const cells = Array.from({ length: Math.ceil((first + days) / 7) * 7 }, (_, i) => i - first + 1);
  return (
    <table className={styles.calendar}>
      <thead><tr>{DAYS.map(day => <th key={day} scope='col'>{day}</th>)}</tr></thead>
      <tbody>{Array.from({ length: cells.length / 7 }, (_, week) => (
        <tr key={week}>{cells.slice(week * 7, week * 7 + 7).map(day => {
          if (day < 1 || day > days) return <td key={day} className={styles.noDay} />;
          const date = `${month}-${String(day).padStart(2, '0')}`;
          return (
            <td key={day} aria-current={date === today ? 'date' : undefined}>
              <span className={styles.day}>{day}</span>
              {posts.filter(post => post.at && kenyaDate(post.at) === date).map(post => (
                <PostButton key={post.post_id} post={post} onOpen={onOpen} className={styles.onDay}>
                  <b>{kenyaClock(post.at!)}</b><span>{post.title}</span>{MARK[post.state] && <small>{MARK[post.state]}</small>}
                </PostButton>
              ))}
            </td>
          );
        })}</tr>
      ))}</tbody>
    </table>
  );
}

/** One post with its picture, its time and where it goes */
export function PostRow({ post, onOpen, when }: { post: PlannedPost; onOpen: (post: PlannedPost) => void; when: string }) {
  return (
    <li>
      <PostButton post={post} onOpen={onOpen} className={styles.postRow}>
        <PostThumb assetId={post.asset_id} figure={post.figure} size={78} />
        <span><small>{when}</small><b>{post.title}</b><small>{post.platforms.join(', ')}{MARK[post.state] && `. ${MARK[post.state]}`}</small></span>
        <Icon name='next' />
      </PostButton>
    </li>
  );
}

/** When a post with no day on the calendar goes out */
export const noDay = (post: PlannedPost) => post.at ? `Its time passed: ${dayMonth(post.at)}, ${kenyaClock(post.at)}` : 'As soon as posting is on';

/** The month: a calendar, or a list on a phone */
export default function Calendar({ month, posts, today, onOpen }: { month: string; posts: readonly PlannedPost[] | undefined; today: string; onOpen: (post: PlannedPost) => void }) {
  const phone = usePhone();
  if (!phone) return <Month month={month} posts={posts ?? []} today={today} onOpen={onOpen} />;
  if (!posts) return <div className={styles.padded}><LoadingShape lines={4} /></div>;
  return posts.length ? <ul className={styles.postRows}>{posts.map(post => <PostRow key={post.post_id} post={post} onOpen={onOpen} when={shortWhen(post.at!)} />)}</ul>
    : <p className={styles.padded}>No posts are on this month.</p>;
}
