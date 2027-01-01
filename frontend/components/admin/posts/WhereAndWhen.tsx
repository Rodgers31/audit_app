'use client';

import { Tick } from '@/components/admin/kit';
import type { DocumentTarget, SocialAccount } from '@/lib/api/social';
import type { CivilCandidate } from '@/components/admin/social/socialDocument';
import { PLATFORM } from './posts';
import { kenyaFirst } from './times';
import styles from './posts.module.css';

const NEEDS_PICTURE = new Set(['instagram', 'tiktok']);

/** One sentence on what stands between this account and a post. */
export function accountNote(account: SocialAccount, hasPicture: boolean, twins: boolean, storeOff = true): string {
  const name = account.platform === 'facebook' || twins ? `${account.display_name}${account.platform === 'facebook' ? ' page' : ''}. ` : '';
  const state = account.connection_state !== 'connected' ? 'Not connected'
    : account.publishing_enabled ? 'Connected' : 'Connected, but posting to it is off';
  return `${name}${state}${NEEDS_PICTURE.has(account.platform) ? `. It needs a picture, and this post ${hasPicture ? 'has one' : `has none${storeOff ? ' that can be sent yet' : ''}`}` : ''}`;
}

export function Where({ accounts, targets, getsPicture, storeOff, onSelect }: {
  accounts: readonly SocialAccount[]; targets: readonly DocumentTarget[];
  /** Will this account get a picture? Asked without an account for one that isn't ticked. */
  getsPicture: (target?: DocumentTarget) => boolean;
  /** No picture we make can be saved yet */
  storeOff: boolean;
  onSelect: (account: string, on: boolean) => void;
}) {
  const platforms = accounts.map(account => account.platform);
  return <>
    {accounts.map(account => {
      const target = targets.find(given => given.account_id === account.id);
      const twins = platforms.filter(platform => platform === account.platform).length > 1;
      const has = getsPicture(target);
      return <Tick key={account.id} checked={!!target} disabled={!target && !has && NEEDS_PICTURE.has(account.platform)} onChange={on => onSelect(account.id, on)} note={accountNote(account, has, twins, storeOff)}>{PLATFORM[account.platform]}</Tick>;
    })}
    {targets.filter(target => !accounts.some(account => account.id === target.account_id)).map(target => (
      <Tick key={target.account_id} checked onChange={() => onSelect(target.account_id, false)} note='We can’t find this account any more. Untick it to leave it out.'>An account that’s gone</Tick>
    ))}
  </>;
}

export type When = 'now' | 'at';
export function WhenToPost({ postingOn, when, onWhen, localTime, onLocalTime, timeZone, onTimeZone, error, choices, offset, onOffset, utc, disabled }: {
  /** Nothing when we can't tell */
  postingOn: boolean | undefined;
  when: When; onWhen: (when: When) => void;
  localTime: string; onLocalTime: (value: string) => void;
  timeZone: string; onTimeZone: (value: string) => void;
  error?: string;
  /** More than one when the clocks go back and the hour comes twice */
  choices: readonly CivilCandidate[]; offset: string; onOffset: (value: string) => void;
  utc: string | null;
  disabled?: boolean;
}) {
  const passed = !!utc && Date.parse(utc) <= Date.now();
  return (
    <fieldset className={styles.when} disabled={disabled}>
      <legend className='sr-only'>When</legend>
      <div>
        <label data-on={when === 'now' || undefined}>
          <input type='radio' name='when' checked={when === 'now'} onChange={() => onWhen('now')} />
          <span><b>When I approve it</b><small>{postingOn === undefined ? 'Goes out right away if posting is on' : postingOn ? 'Goes out right away' : 'Waits until posting is on'}</small></span>
        </label>
        <label data-on={when === 'at' || undefined}>
          <input type='radio' name='when' checked={when === 'at'} onChange={() => onWhen('at')} />
          <span><b>Pick a time</b><small>{utc ? kenyaFirst(utc) : 'You choose the day and the hour'}</small></span>
        </label>
      </div>
      {when === 'at' && (
        <div className={styles.time}>
          <label>Day and time<input type='datetime-local' value={localTime} onChange={event => onLocalTime(event.target.value)} /></label>
          <label>Time zone<input value={timeZone} spellCheck={false} onChange={event => onTimeZone(event.target.value)} /></label>
          {choices.length > 1 && <label>The clocks change, so this hour comes twice<select value={offset} onChange={event => onOffset(event.target.value)}><option value=''>Pick one</option>{choices.map(choice => <option key={choice.offset} value={choice.offset}>{kenyaFirst(choice.utc)}</option>)}</select></label>}
          {error && <p role='alert'>{error}</p>}
          {passed && <p role='alert'>That time has passed. Pick a later one.</p>}
        </div>
      )}
    </fieldset>
  );
}
