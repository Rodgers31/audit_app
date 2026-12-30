'use client';

import { LinkButton } from '@/components/kit';
import { useState } from 'react';
import styles from './home.module.css';
import { useHomeWords } from './useHomeWords';

/** Shares the address of a page: the phone's own share sheet, or a copied link. */
export default function ShareLink({ path, title }: { path: string; title: string }) {
  const { say } = useHomeWords();
  const [said, setSaid] = useState<'copied' | 'notCopied' | null>(null);

  async function share() {
    const url = new URL(path, window.location.origin).href;
    setSaid(null);
    try {
      if (window.matchMedia('(pointer: coarse)').matches && typeof navigator.share === 'function') {
        await navigator.share({ title, url });
      } else {
        await navigator.clipboard.writeText(url);
        setSaid('copied');
      }
    } catch (error) {
      // Closing the share sheet is not a fault.
      if (!(error instanceof DOMException && error.name === 'AbortError')) setSaid('notCopied');
    }
  }

  return <>
    <LinkButton onClick={() => void share()}>{say('share')}<span className='sr-only'>: {title}</span></LinkButton>
    <span role='status' className={said ? styles.shareSaid : 'sr-only'}>{said && say(said)}</span>
  </>;
}
