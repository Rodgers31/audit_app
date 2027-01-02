/** @jest-environment node */
import { NextRequest } from 'next/server';
import { GET } from '@/app/api/cron/server-watch/route';
import vercel from '@/vercel.json';

const DSN = 'https://0123456789abcdef0123456789abcdef@o1.ingest.us.sentry.io/42';
const ask = (header?: string) => GET(new NextRequest('https://www.auditgava.com/api/cron/server-watch', header ? { headers: { authorization: header } } : undefined));
const fetched = jest.fn();
const before = { ...process.env };
beforeEach(() => {
  process.env = { ...before, CRON_SECRET: 'made-up', NEXT_PUBLIC_SENTRY_DSN: DSN, NEXT_PUBLIC_API_URL: 'https://api.example.invalid', INTERNAL_API_URL: undefined } as NodeJS.ProcessEnv;
  delete process.env.INTERNAL_API_URL;
  fetched.mockReset(); global.fetch = fetched;
  jest.useFakeTimers();
});
afterEach(() => { jest.useRealTimers(); process.env = before; });
const reply = (ok: boolean) => ({ ok });
async function whole(header = 'Bearer made-up') {
  const answer = ask(header);
  await jest.advanceTimersByTimeAsync(30_000);
  return answer;
}

test('only Vercel may ask, and without the secret nobody can', async () => {
  for (const header of [undefined, 'Bearer wrong', 'Bearer made-u', 'made-up']) expect((await ask(header)).status).toBe(401);
  delete process.env.CRON_SECRET;
  expect((await ask('Bearer undefined')).status).toBe(503);
  expect(fetched).not.toHaveBeenCalled();
});

test('a server that answers is asked once and nobody is told', async () => {
  fetched.mockResolvedValue(reply(true));
  const answer = await ask('Bearer made-up');
  expect(await answer.json()).toEqual({ server: 'up' });
  expect(fetched).toHaveBeenCalledTimes(1);
  expect(fetched.mock.calls[0][0]).toBe('https://api.example.invalid/health/ready');
});

test('one failure is not enough: it waits half a minute and asks again', async () => {
  fetched.mockRejectedValueOnce(Error('no answer')).mockResolvedValueOnce(reply(true));
  expect(await (await whole()).json()).toEqual({ server: 'up', second_try: true });
  expect(fetched).toHaveBeenCalledTimes(2);
});

test('two failures leave one error in Sentry, always the same one', async () => {
  const sent: { fingerprint: string[]; tags: object; environment: string }[] = [];
  fetched.mockImplementation(async (url: string, options: { body?: string }) => {
    if (!url.includes('sentry')) return reply(false);
    expect(url).toBe('https://o1.ingest.us.sentry.io/api/42/envelope/');
    sent.push(JSON.parse(options.body!.split('\n')[2]));
    return reply(true);
  });
  for (let round = 0; round < 2; round += 1) expect(await (await whole()).json()).toEqual({ server: 'down', told: true });
  expect(sent).toHaveLength(2);
  expect(sent[0]).toMatchObject({ fingerprint: ['auditgava-server-watch'], tags: { watch: 'server-down' }, environment: 'production' });
  expect(sent[1].fingerprint).toEqual(sent[0].fingerprint);
});

test('when Sentry can’t be told it says so in Vercel’s own log', async () => {
  fetched.mockResolvedValue(reply(false));
  const answer = await whole();
  expect(answer.status).toBe(500);
  expect(await answer.json()).toEqual({ server: 'down', told: false });
  process.env.NEXT_PUBLIC_SENTRY_DSN = 'http://somewhere.else/1';
  expect((await whole()).status).toBe(500);
  expect(fetched.mock.calls.some(([url]) => String(url).includes('somewhere'))).toBe(false);
});

test('Vercel asks every five minutes', () => {
  expect(vercel.crons).toEqual([{ path: '/api/cron/server-watch', schedule: '*/5 * * * *' }]);
});
