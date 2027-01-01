'use client';

import { useState } from 'react';
import { useMediaPreview } from '@/lib/hooks/useSocialMedia';
import styles from './pictures.module.css';

/**
 * A saved picture, by an address that works for two minutes. When it can't be
 * shown, its place says so, because an empty frame looks like a white picture.
 */
export default function OwnPicture({ id, words, wide = false, hidden = false }: {
  id: string;
  /** What it shows, for blind readers */
  words: string | null;
  /** As wide as its space, and not 64 px */
  wide?: boolean;
  /** The words already stand beside it */
  hidden?: boolean;
}) {
  const [broken, setBroken] = useState(false);
  const { data, isPending } = useMediaPreview(id, true);
  const size = `${styles.thumb} ${wide ? styles.thumbWide : ''}`;
  const said = words || 'A picture with no description';
  if (!data || broken) return <span className={`${size} ${styles.thumbNone}`} role={hidden ? undefined : 'img'} aria-label={hidden ? undefined : said} aria-hidden={hidden || undefined}>{isPending ? '' : 'Can’t show it now'}</span>;
  if (data.asset.mime_type === 'video/mp4') return <video className={size} src={data.url} muted playsInline preload='metadata' aria-label={hidden ? undefined : said} aria-hidden={hidden || undefined} controls={wide} onError={() => setBroken(true)} />;
  // eslint-disable-next-line @next/next/no-img-element -- a private address that stops working in two minutes
  return <img className={size} src={data.url} alt={hidden ? '' : said} referrerPolicy='no-referrer' onError={() => setBroken(true)} />;
}
