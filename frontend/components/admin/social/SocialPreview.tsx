import PostPreview from '@/components/admin/posts/PostPreview';
import type { Figure } from '@/components/admin/posts/posts';
import { DocumentTarget, SocialAccount, SocialContent, TargetValidation } from '@/lib/api/social';
import { threadsConservativeLength, xWeightedLength } from '@/lib/socialPlatformCounters';
import { platformLabels, postDestinationIssue, resolveContent } from './socialDocument';
import styles from './social.module.css';

const withHash = (tag: string) => tag.startsWith('#') ? tag : '#' + tag;

/** How one account's version will look, with what the platform itself will change about it. */
export default function SocialPreview({ master, target, account, validation, figure = null, pictureGoes = false }: {
  master: SocialContent; target?: DocumentTarget; account?: SocialAccount; validation?: TargetValidation;
  /** Its picture shows while the post has no file of its own */
  figure?: Figure | null;
  /** That picture is made and sent with the post */
  pictureGoes?: boolean;
}) {
  const content = resolveContent(master, target);
  const resolved = validation?.resolved_preview;
  const text = typeof resolved?.text === 'string' ? resolved.text : content.text;
  const link = resolved && ('link' in resolved) ? (typeof resolved.link === 'string' ? resolved.link : null) : content.link;
  const rendered = [text, content.hashtags.map(withHash).join(' '), link].filter(Boolean).join('\n\n');
  const platform = account?.platform ?? null;
  const xCount = platform === 'x' ? xWeightedLength(rendered) : undefined;
  const threadsCount = platform === 'threads' ? threadsConservativeLength(rendered) : undefined;
  const destinationIssue = postDestinationIssue(content);
  return <div className={styles.fields}>
    <PostPreview platform={platform ?? 'facebook'} name={account?.display_name ?? 'AuditGava'} words={text} hashtags={content.hashtags} link={link} media={content.media} figure={figure} />
    {content.media.map((item, index) => {
      const seen = resolved?.assets?.find(asset => asset.asset_id === item.asset_id), described = item.alt_text || seen?.alt_text;
      const which = `${seen?.mime_type === 'video/mp4' ? 'Video' : 'Picture'} ${index + 1}`;
      return <p key={`${item.asset_id}-${index}`} className={styles.muted}>{described ? `${which}, for blind readers: ${described}` : `${which} has no description for blind readers.`}{typeof seen?.width === 'number' && typeof seen.height === 'number' ? ` It is ${seen.width} by ${seen.height}.` : ''}</p>;
    })}
    {!content.media.length && figure && !pictureGoes && <p className={styles.muted}>Pictures can’t be sent yet. {platform === 'instagram' || platform === 'tiktok' ? `${platformLabels[platform]} needs one, so this can’t go out there.` : 'This goes out with its words and its link.'}</p>}
    {platform === 'instagram' && link && <p className={styles.muted}>Nobody can tap a link on Instagram, so it isn’t shown there.</p>}
    {platform === 'tiktok' && <p className={styles.muted}>{target?.tiktok_options?.mode === 'draft' ? 'It goes to your TikTok inbox. You finish and post it there.' : 'TikTok asks you to choose who sees it and to agree before it goes out. Both are under “More”.'}</p>}
    {destinationIssue && <p className={styles.notice}>{destinationIssue}</p>}
    {xCount && <p className={styles.muted} aria-live='polite'>{xCount.length === null ? `We can’t count the letters for X: ${xCount.error}` : `${xCount.length} of 280 letters on X, with the hashtags and the link.`} Posting to X costs money.</p>}
    {threadsCount && <p className={styles.muted} aria-live='polite'>{threadsCount.length === null ? threadsCount.error : `${threadsCount.length} of 500 letters on Threads.`} The first hashtag is its topic.</p>}
  </div>;
}
