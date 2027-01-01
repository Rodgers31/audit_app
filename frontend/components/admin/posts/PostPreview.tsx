'use client';

import { PostPicture } from '@/components/admin/kit';
import OwnPicture from '@/components/admin/pictures/OwnPicture';
import { auditgavaUrl } from '@/components/admin/social/socialDocument';
import type { MediaReference, SocialPlatform } from '@/lib/api/social';
import { pageTitle, shortLink } from './links';
import type { Figure } from './posts';
import styles from './posts.module.css';

const tags = (hashtags: readonly string[]) => hashtags.map(tag => tag.startsWith('#') ? tag : `#${tag}`).join(' ');

/** The page under a post, as Facebook shows it. It opens the page, when that is one of ours. */
function LinkCard({ link }: { link: string }) {
  const title = pageTitle(link), safe = auditgavaUrl(link);
  const inside = <><span>{title ? shortLink(link).split(/[/?#]/)[0] : shortLink(link)}</span>{title && <b>{title}</b>}</>;
  return safe ? <a href={safe} target='_blank' rel='noopener noreferrer' className={styles.linkCard}>{inside}</a> : <div className={styles.linkCard}>{inside}</div>;
}

/** About how the post will look. Facebook shows the words first and the page under the picture; Instagram starts with the picture and has no link to tap. */
export default function PostPreview({ platform, name, words, hashtags, link, media, figure, children }: {
  platform: SocialPlatform | null; name: string; words: string; hashtags: readonly string[]; link: string | null;
  media: readonly MediaReference[];
  /** Draws the picture while the post has no file of its own */
  figure: Pick<Figure, 'picture' | 'sentence' | 'source' | 'early'> | null;
  children?: React.ReactNode;
}) {
  const pictureFirst = platform === 'instagram' || platform === 'tiktok';
  const text = (
    <div className={styles.said}>
      <p>{words || 'Your words will show here.'}</p>
      {hashtags.length > 0 && <p className={styles.hashtags}>{platform === 'threads' ? `Topic: ${hashtags[0].replace(/^#/, '')}` : tags(hashtags)}</p>}
    </div>
  );
  return (
    <section className={styles.preview} aria-label='How the post will look'>
      <div className={styles.by}><i aria-hidden='true'>AG</i><div><b>{name}</b><span>Just now</span></div></div>
      {!pictureFirst && text}
      {media.length ? <div className={styles.ownMedia}>{media.map((item, index) => <OwnPicture key={`${item.asset_id}-${index}`} id={item.asset_id} words={item.alt_text ?? null} wide />)}</div>
        : figure && <div className={styles.figurePicture}><PostPicture figure={figure} /></div>}
      {pictureFirst && text}
      {link && !pictureFirst && <LinkCard link={link} />}
      {platform === 'facebook' && <div className={styles.likes} aria-hidden='true'><span>Like</span><span>Comment</span><span>Share</span></div>}
      {children}
    </section>
  );
}
