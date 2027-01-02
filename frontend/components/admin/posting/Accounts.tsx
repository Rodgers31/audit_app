'use client';

import { useState } from 'react';
import { useMutation, useQueries } from '@tanstack/react-query';
import { AdminTag, Row, Rows, Switch } from '@/components/admin/kit';
import { Box, Button } from '@/components/kit';
import type { AccountSwitch, Posting } from '@/lib/api/posting';
import { decodeAccountPublishing, SOCIAL_PLATFORMS, type SocialPlatform } from '@/lib/api/social';
import { recoveredSocialCommand } from '@/lib/api/socialCommandRecovery';
import { connectionApi, ConnectionError } from '@/lib/api/socialConnections';
import { platformConnectionApi } from '@/lib/api/socialPlatformConnections';
import { dayMonth, dayMonthYear } from '@/lib/admin/kenyaTime';
import { useAdmin } from '@/lib/auth/admin';
import { useAuth } from '@/lib/auth/AuthProvider';
import { useSocialMutation } from '@/lib/hooks/useSocial';
import { useMetaConnectionStatus } from '@/lib/hooks/useSocialConnections';
import { useReadPostingAgain } from '@/lib/hooks/usePosting';
import { PLATFORM_NAMES } from './words';
import styles from './posting.module.css';

const META: readonly SocialPlatform[] = ['facebook', 'instagram'];
/** What is worth knowing before connecting one. */
const ABOUT: Partial<Record<SocialPlatform, string>> = { x: 'X charges for posting from another app', tiktok: 'Takes video only' };
const PRIVATE = 'CALLBACK_INGRESS_UNVERIFIED';

const CHECK_SAYS: Record<string, string> = {
  ACCOUNT_MUST_BE_PAUSED: 'Turn off Facebook and Instagram first. They share one permission, and it can only be checked while both are off.',
  GRANT_REVOKED: 'Its permission has run out. It has to be connected again.',
  CREDENTIAL_UNAVAILABLE: 'Its permission has run out or was taken back. It has to be connected again.',
  ACCOUNT_DISCONNECTED: 'It isn’t connected any more.',
  VERSION_CONFLICT: 'Something changed while it was being checked. Check it again.',
  PRIVACY_GRANT_BLOCKED: 'Somebody asked for their data to be removed. That has to be settled first.',
  ACCOUNT_HELD: 'It was stopped for safety after something went wrong. That has to be sorted out first.',
  ACCOUNT_BUSY: 'A post to it is still on its way. Check it again when that is settled.',
};

/** The permission runs out on a date. Said a month ahead, because nothing can be posted after it. */
const ending = (account: AccountSwitch) => {
  if (!account.access_ends_at) return null;
  const days = (Date.parse(account.access_ends_at) - Date.now()) / 86_400_000;
  return days <= 0 ? null : days < 31 ? `Its permission runs out on ${dayMonthYear(account.access_ends_at)}.` : null;
};

function AccountRow({ account, posting }: { account: AccountSwitch; posting: Posting }) {
  const { user } = useAuth(), { isAdmin } = useAdmin();
  const again = useReadPostingAgain(), change = useSocialMutation();
  const [says, setSays] = useState<string | null>(null);
  const label = PLATFORM_NAMES[account.platform], meta = META.includes(account.platform);
  const fence = { expected_controls_version: posting.controls_version, expected_state: account.state_token };

  const check = useMutation({
    mutationFn: () => {
      const body = { ...fence, reason: 'An admin checked that it lets us post.' };
      return recoveredSocialCommand(user!.id, 'post', `/accounts/${account.account_id}/verify-publishing-access`, body, key => connectionApi.verifyPublishingAccess(account.account_id, body, key));
    },
    onSuccess: ({ enable_available: ready }) => setSays(ready ? 'It lets us post. You can turn it on.' : 'The permission is there, but our side isn’t set up to send to it yet.'),
    onError: error => setSays((error instanceof ConnectionError && CHECK_SAYS[error.code]) || 'We couldn’t check it, so we don’t know. Try again.'),
    onSettled: again,
  });
  const turn = async (on: boolean) => {
    setSays(null);
    try {
      await change.run(`/accounts/${account.account_id}/publishing`, { ...fence, publishing_enabled: on, reason: on ? 'An admin turned this account on.' : 'An admin turned this account off.' }, value => {
        const answer = decodeAccountPublishing(value);
        if (answer.account_id !== account.account_id || answer.publishing_enabled !== on) throw new Error('The answer was about something else.');
        return answer;
      }, { method: 'patch' });
    } catch { setSays('We don’t know if that worked. This is how it stands now.'); }
    await again();
  };
  const busy = change.isPending || check.isPending || !isAdmin;
  const off = !account.on && !account.can_turn_on ? account.reasons[0] : undefined;
  return (
    <Row title={label} note={<>
      {account.name}. {account.checked_at ? `Last checked ${dayMonth(account.checked_at)}` : 'Never checked'}
      {ending(account) && <span className={styles.soon}>{ending(account)}</span>}
      {says && <span className={styles.soon} role='status'>{says}</span>}
    </>}>
      <AdminTag tone={account.connected ? 'green' : 'grey'}>{account.connected ? 'Connected' : 'Not connected'}</AdminTag>
      {meta && account.connected && <Button disabled={busy} onClick={() => { setSays(null); check.mutate(); }}>{check.isPending ? 'Checking…' : <>Check it<span className='sr-only'>: {label}</span></>}</Button>}
      <Switch on={account.on} busy={busy} off={off} label={`Post to ${label}`} onChange={turn} />
    </Row>
  );
}

/** Every place a post can go, whether or not an account is connected there. */
export default function Accounts({ posting, onConnect }: { posting: Posting; onConnect: (platform: SocialPlatform) => void }) {
  const { user } = useAuth(), { isAdmin } = useAdmin();
  const meta = useMetaConnectionStatus();
  const missing = SOCIAL_PLATFORMS.filter(platform => !posting.accounts.some(account => account.platform === platform));
  const others = (['threads', 'x', 'tiktok'] as const).filter(platform => missing.includes(platform));
  const status = useQueries({ queries: others.map(platform => ({
    queryKey: ['social-platform-status', platform, user?.id], queryFn: () => platformConnectionApi.status(platform), enabled: isAdmin, retry: false, refetchOnWindowFocus: false,
  })) });
  const answer = (platform: SocialPlatform) => META.includes(platform) ? meta : status[others.indexOf(platform as (typeof others)[number])];
  const why = (platform: SocialPlatform) => {
    const { data, error } = answer(platform);
    return data ? data.available ? null : data.blockers.includes(PRIVATE) ? 'Can’t be connected yet' : 'Our side isn’t set up for it yet' : error ? 'We can’t tell right now if it can be connected' : '';
  };
  const held = missing.some(platform => answer(platform).data?.blockers.includes(PRIVATE));
  return (
    <Box title='Accounts' line='Each has its own switch. The main switch above stops them all.'
      foot={held && <p className={styles.foot}>New accounts can’t be connected yet. Signing in sends a private code through the companies that host this site, and we haven’t confirmed that they don’t keep a copy.</p>}>
      <Rows label='Accounts'>
        {SOCIAL_PLATFORMS.flatMap(platform => {
          const mine = posting.accounts.filter(account => account.platform === platform);
          if (mine.length) return mine.map(account => <AccountRow key={account.account_id} account={account} posting={posting} />);
          const reason = why(platform);
          return [
            <Row key={platform} title={PLATFORM_NAMES[platform]} note={[ABOUT[platform], reason === null ? !ABOUT[platform] && 'Ready to connect when you want it' : reason].filter(Boolean).join('. ') || ' '}>
              <AdminTag>Not connected</AdminTag>
              {reason === null && <Button onClick={() => onConnect(platform)}>Connect<span className='sr-only'> {PLATFORM_NAMES[platform]}</span></Button>}
            </Row>,
          ];
        })}
      </Rows>
    </Box>
  );
}
