import { randomUUID, timingSafeEqual } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getApiBase } from '@/lib/api/base';

/**
 * Is our own server up? It sends the admin emails, so if it is down it can't
 * say so. Vercel calls this every five minutes (vercel.json), and after two
 * failures it leaves one error in Sentry, which writes the email. Every failure
 * has the same fingerprint, so a long outage is one problem there, not many.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Longer than the server needs to restart itself, so that alone is never an alarm. */
const WAIT = 30_000;
const PATIENCE = 10_000;

function isVercel(request: NextRequest, secret: string): boolean {
  const given = Buffer.from(request.headers.get('authorization') ?? ''), expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

async function isUp(): Promise<boolean> {
  try {
    const answer = await fetch(`${getApiBase()}/health/ready`, { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(PATIENCE) });
    return answer.ok;
  } catch {
    return false;
  }
}

async function report(): Promise<boolean> {
  const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
  if (!dsn) return false;
  try {
    const target = new URL(dsn);
    if (target.protocol !== 'https:' || !target.hostname.endsWith('.sentry.io') || !target.username) return false;
    const id = randomUUID().replaceAll('-', '');
    const event = {
      event_id: id, timestamp: new Date().toISOString(), platform: 'node', level: 'error', environment: 'production',
      fingerprint: ['auditgava-server-watch'], tags: { watch: 'server-down' },
      exception: { values: [{ type: 'ServerDown', value: 'The server did not answer twice, half a minute apart' }] },
    };
    const sent = await fetch(`${target.origin}/api${target.pathname}/envelope/`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-sentry-envelope' }, redirect: 'error', signal: AbortSignal.timeout(5_000),
      body: [JSON.stringify({ event_id: id, dsn }), JSON.stringify({ type: 'event' }), JSON.stringify(event)].join('\n'),
    });
    return sent.ok;
  } catch {
    return false;
  }
}

const say = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return say({ error: 'not_configured' }, 503);
  if (!isVercel(request, secret)) return say({ error: 'not_allowed' }, 401);
  if (await isUp()) return say({ server: 'up' });
  await new Promise(resolve => setTimeout(resolve, WAIT));
  if (await isUp()) return say({ server: 'up', second_try: true });
  // A 500 when nobody could be told, so that Vercel's own log shows it.
  const told = await report();
  return say({ server: 'down', told }, told ? 200 : 500);
}
