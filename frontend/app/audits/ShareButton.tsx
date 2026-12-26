'use client';

import { useState } from 'react';
import { Button } from '@/components/kit';
import { AUDITS_PAGE_WORDS } from '@/lib/i18n/messages/audits';
import { useWords } from './words';
import styles from './audits.module.css';

/** Opens the phone's own share sheet, or copies the page's address with what the reader chose. */
export default function ShareButton({ title }: { title: string }) {
  const word = useWords(AUDITS_PAGE_WORDS);
  const [said, setSaid] = useState<'copied' | 'copyByHand' | null>(null);
  async function share() {
    setSaid(null);
    const url = window.location.href;
    try {
      if (window.matchMedia('(pointer: coarse)').matches && typeof navigator.share === 'function') await navigator.share({ title, url });
      else { await navigator.clipboard.writeText(url); setSaid('copied'); }
    } catch (error) {
      // The reader closed the share sheet.
      if (!(error instanceof DOMException && error.name === 'AbortError')) setSaid('copyByHand');
    }
  }
  return <><Button onClick={share}>{word('share')}</Button><span role='status' className={said ? styles.said : 'sr-only'}>{said && word(said)}</span></>;
}
