'use client';

import { useRef, useState } from 'react';
import { Button } from '@/components/kit';
import { usePageWords } from '@/lib/i18n/pageWords';
import { same } from '@/lib/i18n/words';
import styles from './money.module.css';

const WORDS = {
  share: same('Share', 'Shiriki'),
  copied: same('Link copied', 'Kiungo kimenakiliwa'),
  copyThis: same('Copy this link', 'Nakili kiungo hiki'),
};

/** Shares the address as it stands, so the year and the open group go with it. */
export function ShareButton({ title }: { title: string }) {
  const word = usePageWords(WORDS);
  const busy = useRef(false);
  const [copied, setCopied] = useState(false);
  const [byHand, setByHand] = useState('');

  async function share() {
    if (busy.current) return;
    busy.current = true;
    setCopied(false);
    setByHand('');
    const url = window.location.href;
    try {
      if (window.matchMedia?.('(pointer: coarse)').matches && typeof navigator.share === 'function') await navigator.share({ title, url });
      else {
        await navigator.clipboard.writeText(url);
        setCopied(true);
      }
    } catch (error) {
      // Closing the phone's own share sheet is not a failure.
      if (!(error instanceof DOMException && error.name === 'AbortError')) setByHand(url);
    } finally {
      busy.current = false;
    }
  }

  return (
    <span className={styles.share}>
      <Button onClick={() => { void share(); }}>{word('share')}</Button>
      <span role='status' className={copied ? styles.shareSaid : 'sr-only'}>{copied && word('copied')}</span>
      {byHand && <input readOnly autoFocus aria-label={word('copyThis')} value={byHand} className={styles.shareLink} onFocus={event => event.currentTarget.select()} />}
    </span>
  );
}
