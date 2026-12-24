'use client';

import { useId, useRef, useState } from 'react';
import { Button } from '@/components/kit';
import InfoSheet from '@/components/ui/InfoSheet';
import { useSay } from '@/lib/counties/words';
import { COUNTY_SHARE_WORDS } from '@/lib/i18n/messages/countyExplorer';

/** Shares the page as it is now: the address already holds the question, the county and the tab. */
export default function ShareLink() {
  const say = useSay(COUNTY_SHARE_WORDS);
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState('');
  const [done, setDone] = useState<'copied' | 'copyYourself' | null>(null);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setDone('copied');
    } catch {
      field.current?.select();
      setDone('copyYourself');
    }
  }

  return (
    <InfoSheet title={say('share')} trigger={({ onClick, ...props }) => (
      <Button {...props} onClick={() => { setUrl(window.location.href); setDone(null); onClick(); }}>{say('share')}</Button>
    )}>
      <label htmlFor={id} className='block text-sm font-semibold'>{say('link')}</label>
      <input id={id} ref={field} type='url' readOnly value={url} onFocus={event => event.currentTarget.select()}
        className='my-2 block min-h-11 w-full rounded border border-neutral-border bg-surface-elevated px-3 text-sm' />
      <Button kind='main' onClick={copy}>{say('copy')}</Button>
      <p role='status' className='mt-2 text-sm'>{done && say(done)}</p>
    </InfoSheet>
  );
}
