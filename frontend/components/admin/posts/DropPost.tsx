'use client';

import { useState } from 'react';
import { DangerButton, Dialog, Tick } from '@/components/admin/kit';
import { Button } from '@/components/kit';
import { decodePost, SocialApiError, toSocialError, type SocialPost } from '@/lib/api/social';
import { useSocialMutation } from '@/lib/hooks/useSocial';
import { plainError } from './words';

export const REASONS = ['It doesn’t say anything new', 'The figure is wrong', 'The words are wrong'] as const;

/** Asks why, then drops a post that waits for a check. It can be brought back, and the reason is in the history. */
export default function DropPost({ post, onClose, onDropped }: {
  /** The post being dropped, or nothing while the question is closed */
  post: Pick<SocialPost, 'id' | 'version'> | null;
  onClose: () => void;
  onDropped: (dropped: SocialPost) => void;
}) {
  const command = useSocialMutation();
  const [why, setWhy] = useState<readonly string[]>([REASONS[0]]);
  const close = () => { if (!command.isPending) { command.reset(); setWhy([REASONS[0]]); onClose(); } };
  async function drop() {
    if (!post || !why.length) return;
    try {
      const dropped = await command.run(`/posts/${encodeURIComponent(post.id)}/reject`, { expected_version: post.version, reason: REASONS.filter(reason => why.includes(reason)).join('. ') }, value => {
        const detail = decodePost(value);
        if (detail.id !== post.id) throw new SocialApiError('INVALID_RESPONSE', 'The command response belongs to another post.');
        return detail;
      }, { postId: post.id });
      setWhy([REASONS[0]]);
      onDropped(dropped);
    } catch { /* The reason is shown below, and the same button tries again. */ }
  }
  return (
    <Dialog open={!!post} title='Why drop it?' onClose={close}
      actions={<><DangerButton onClick={drop} disabled={command.isPending || !why.length}>Drop it</DangerButton><Button onClick={close} disabled={command.isPending}>Keep it</Button></>}>
      {REASONS.map(reason => (
        <Tick key={reason} checked={why.includes(reason)} disabled={command.isPending}
          onChange={on => setWhy(on ? [...why, reason] : why.filter(given => given !== reason))}>{reason}</Tick>
      ))}
      <p>It moves to Dropped. You can bring it back.</p>
      {command.error && <p role='alert'>{plainError(toSocialError(command.error))}</p>}
    </Dialog>
  );
}
