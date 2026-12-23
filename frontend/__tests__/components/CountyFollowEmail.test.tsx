import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import CountyFollowEmail from '@/components/county/CountyFollowEmail';

let mockSignedIn = true;
jest.mock('@/lib/auth/AuthProvider', () => ({
  useAuth: () => ({ authUser: mockSignedIn ? { id: 'acct-id' } : null, isAuthenticated: mockSignedIn }),
}));
jest.mock('@/lib/auth/WatchlistProvider', () => ({
  useWatchlist: () => ({
    items: [{ id: 1, user_id: 'acct-id', item_type: 'county', item_id: '001', notify: true }],
    isWatching: () => true,
    watchId: () => 1,
  }),
}));
jest.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    auth: { getSession: async () => ({ data: { session: { user: { id: 'acct-id' }, access_token: 'inert' } } }) },
  }),
}));

const notice = 'Email me when a new audit or budget report is published for this county.';
const digest = 'a'.repeat(64);
const response = (state: string) => ({
  ok: true, json: async () => ({ state, notice, notice_version: 'county-report-email-v1', notice_digest: digest }),
});

beforeEach(() => { mockSignedIn = true; });

it('keeps county follow separate from explicit email opt-in and opt-out', async () => {
  const fetcher = jest.fn().mockResolvedValueOnce(response('off'))
    .mockResolvedValueOnce(response('on')).mockResolvedValueOnce(response('off'));
  const previous = global.fetch;
  global.fetch = fetcher;
  try {
    const client = new QueryClient();
    const tree = (open: boolean) => <QueryClientProvider client={client}>
      {open && <CountyFollowEmail countyId="001" open />}
    </QueryClientProvider>;
    const view = render(tree(false));
    expect(fetcher).not.toHaveBeenCalled();
    view.rerender(tree(true));
    expect(await screen.findByText(notice)).toBeVisible();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Report emails are on.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Turn on report emails' }));
    expect(await screen.findByText('Report emails are on.')).toBeVisible();
    expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({
      enabled: true, language: 'en', notice_version: 'county-report-email-v1', notice_digest: digest,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Turn off report emails' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Turn on report emails' })).toBeVisible());
    expect(JSON.parse(fetcher.mock.calls[2][1].body).enabled).toBe(false);
  } finally {
    global.fetch = previous;
  }
});
