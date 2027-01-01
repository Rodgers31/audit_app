import type { Posting, WaitingPost } from '@/lib/api/posting';
import { dayMonth, kenyaClock, weekday } from '@/lib/admin/kenyaTime';

export const PLATFORM_NAMES = { facebook: 'Facebook', instagram: 'Instagram', threads: 'Threads', x: 'X', tiktok: 'TikTok' } as const;

/** "Facebook", "Facebook and Instagram", "Facebook, Instagram and Threads" */
export const together = (names: readonly string[]) => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
export const posts = (count: number, kind = '') => `${count} ${kind && `${kind} `}${count === 1 ? 'post' : 'posts'}`;

/** When a waiting post would go out if posting went on now. */
export const goesOut = (post: WaitingPost) =>
  !post.right_away && post.planned_for ? `${weekday(post.planned_for)} at ${kenyaClock(post.planned_for)} in Kenya`
    : post.planned_for ? `Right away. Its time was ${dayMonth(post.planned_for)}, ${kenyaClock(post.planned_for)} in Kenya`
      : 'Right away';

/** What turning it on sends, in the words of the drawing: "1 approved post goes out to Facebook right away: …" */
export function whatGoesOut(chosen: readonly WaitingPost[]) {
  const now = chosen.filter(post => post.right_away), later = chosen.filter(post => !post.right_away);
  const places = (some: readonly WaitingPost[]) => together(Object.values(PLATFORM_NAMES).filter(name => some.some(post => post.platforms.includes(name))));
  const lines: string[] = [];
  if (now.length) lines.push(`${posts(now.length, 'approved')} ${now.length === 1 ? 'goes' : 'go'} out to ${places(now)} right away${now.length === 1 ? `: ${now[0].title.replace(/[.\s]+$/, '')}` : ''}.`);
  if (later.length) lines.push(`${posts(later.length, 'approved')} ${later.length === 1 ? 'goes' : 'go'} out to ${places(later)} at ${later.length === 1 ? 'its' : 'their'} own time.`);
  return lines;
}

/** The heading of the switch. It never says "on" alone while nothing can be sent. */
export function heading({ on, sender }: Pick<Posting, 'on' | 'sender'>) {
  if (!on) return 'Posting is off';
  if (sender === 'stopped') return 'Posting is on, but the part that sends posts isn’t running.';
  if (sender === 'unknown') return 'Posting is on, but we can’t tell if the part that sends posts is running.';
  return 'Posting is on';
}
