'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getApiBase } from '@/lib/api/base';
import { useAuth } from '@/lib/auth/AuthProvider';
import { useWatchlist } from '@/lib/auth/WatchlistProvider';
import { useLang } from '@/lib/i18n/LangProvider';
import { createClient } from '@/lib/supabase/client';

const messages = {
  on: { en: 'Report emails are on.', sw: 'Barua pepe za ripoti zimewashwa.', plain: 'Report emails are on.' },
  paused: { en: 'Report emails are paused.', sw: 'Barua pepe za ripoti zimesitishwa.', plain: 'Report emails are paused.' },
  unavailable: { en: 'Report emails are unavailable.', sw: 'Barua pepe za ripoti hazipatikani.', plain: 'Report emails are unavailable.' },
  email_unverified: { en: 'Verify your account email to receive reports.', sw: 'Thibitisha barua pepe ya akaunti yako ili kupokea ripoti.', plain: 'Verify your email to receive reports.' },
  error: { en: 'Could not load or save report email settings.', sw: 'Mipangilio ya barua pepe za ripoti haikuweza kupakiwa au kuhifadhiwa.', plain: 'Could not load or save report email settings.' },
  enable: { en: 'Turn on report emails', sw: 'Washa barua pepe za ripoti', plain: 'Turn on report emails' },
  disable: { en: 'Turn off report emails', sw: 'Zima barua pepe za ripoti', plain: 'Turn off report emails' },
} as const;

type Receipt = {
  state: 'on' | 'off' | 'paused' | 'unavailable' | 'follow_required' | 'email_unverified' | 'notice_changed';
  notice: string;
  notice_version: string;
  notice_digest: string;
};

async function requestCountyEmail(routeId: string, accountId: string, lang: string, init: RequestInit): Promise<Receipt> {
  const { data: { session } } = await createClient().auth.getSession();
  if (!session || session.user.id !== accountId) throw new Error('County email account is unavailable');
  const response = await fetch(
    `${getApiBase()}/api/v1/user/county-follow/${encodeURIComponent(routeId)}/email?language=${lang}`,
    {
      ...init, cache: 'no-store', redirect: 'error', credentials: 'omit',
      headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
    },
  );
  if (!response.ok) throw new Error('County email settings are unavailable');
  return response.json();
}

export default function CountyFollowEmail({ countyId, open }: { countyId: string; open: boolean }) {
  const { authUser } = useAuth();
  const { items } = useWatchlist();
  const { lang } = useLang();
  const client = useQueryClient();
  const accountId = authUser?.id ?? '';
  const watchId = items.find(item =>
    item.item_type === 'county' && item.item_id === countyId && item.user_id === accountId)?.id;
  const key = ['county-follow-email', accountId, countyId, watchId, lang];
  const preference = useQuery({
    queryKey: key, enabled: Boolean(accountId && watchId && open), retry: false,
    queryFn: ({ signal }) => requestCountyEmail(countyId, accountId, lang, { signal }),
  });
  const save = useMutation({
    mutationFn: ({ enabled, identity, route, language, notice }: {
      enabled: boolean; identity: string; route: string; language: string; notice: Receipt; queryKey: typeof key;
    }) => requestCountyEmail(route, identity, language, {
      method: 'PUT', body: JSON.stringify({
        enabled, language, notice_version: notice.notice_version, notice_digest: notice.notice_digest,
      }),
    }),
    onSuccess: (receipt, request) => client.setQueryData(request.queryKey, receipt),
  });

  if (!open || !watchId || !accountId) return null;
  if (preference.isError) return <p role='status' className='max-w-60 text-sm'>{messages.error[lang]}</p>;
  const receipt = preference.data;
  if (!receipt || receipt.state === 'follow_required') return null;
  if (receipt.state === 'unavailable' || receipt.state === 'email_unverified') {
    return <p role='status' className='max-w-60 text-sm'>{messages[receipt.state][lang]}</p>;
  }
  const subscribed = receipt.state === 'on' || receipt.state === 'paused';
  return (
    <div className='grid max-w-60 gap-1 border-t border-neutral-border pt-2 text-sm'>
      <p role='status'>{subscribed ? messages[receipt.state === 'paused' ? 'paused' : 'on'][lang] : receipt.notice}</p>
      {save.isError && <p role='status'>{messages.error[lang]}</p>}
      <button type='button' className='audit-control min-h-11 text-left' disabled={save.isPending}
        onClick={() => save.mutate({
          enabled: !subscribed, identity: accountId, route: countyId, language: lang, notice: receipt, queryKey: key,
        })}>
        {messages[subscribed ? 'disable' : 'enable'][lang]}
      </button>
    </div>
  );
}
