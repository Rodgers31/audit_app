import { SOCIAL_PLATFORMS, type SocialPlatform } from './social';
import api from './axios';

/** The posting switch and the accounts behind it, as backend/social/posting_switch.py sends them. */
export interface WaitingPost { post_id: string; title: string; platforms: string[]; planned_for: string | null; right_away: boolean; problem: string | null; /** What its check found. Each is shown, and agreed to, before it is sent. */ warnings: { code: string; text: string }[] }
export interface StartedPost { post_id: string; title: string; platforms: string[] }
export interface AccountSwitch {
  account_id: string; platform: SocialPlatform; name: string; connected: boolean; checked_at: string | null;
  on: boolean; can_turn_on: boolean; reasons: string[]; state_token: string; access_ends_at: string | null;
}
export interface Posting {
  on: boolean; since: string | null; controls_version: number; sender: 'running' | 'stopped' | 'unknown'; sender_seen_at: string | null;
  accounts: AccountSwitch[]; waiting: WaitingPost[]; waiting_total: number; started: StartedPost[]; list_token: string;
}
export interface Turned extends Posting { queued: string[]; held_back: string[] }

const wrong = (): never => { throw new Error('The posting settings came back in a shape we don’t know.'); };
const object = (v: unknown) => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : wrong();
const text = (v: unknown) => typeof v === 'string' ? v : wrong();
const yes = (v: unknown) => typeof v === 'boolean' ? v : wrong();
const count = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : wrong();
const maybe = (v: unknown) => v === null ? null : text(v);
const date = (v: unknown) => { const value = maybe(v); return value === null || Number.isFinite(Date.parse(value)) ? value : wrong(); };
const list = <T,>(v: unknown, read: (item: unknown) => T): T[] => Array.isArray(v) ? v.map(read) : wrong();
const choice = <T extends string>(v: unknown, all: readonly T[]) => all.find(one => one === v) ?? wrong();

const post = (v: unknown) => { const o = object(v); return { post_id: text(o.post_id), title: text(o.title), platforms: list(o.platforms, text) }; };

/** Refuses anything it can't read: a switch must never be drawn from a guess. */
export function decodePosting(v: unknown): Posting {
  const o = object(v);
  return {
    on: yes(o.on), since: date(o.since), controls_version: count(o.controls_version), sender: choice(o.sender, ['running', 'stopped', 'unknown'] as const), sender_seen_at: date(o.sender_seen_at),
    accounts: list(o.accounts, item => {
      const a = object(item);
      const account = { account_id: text(a.account_id), platform: choice(a.platform, SOCIAL_PLATFORMS), name: text(a.name), connected: yes(a.connected), checked_at: date(a.checked_at),
        on: yes(a.on), can_turn_on: yes(a.can_turn_on), reasons: list(a.reasons, text), state_token: text(a.state_token), access_ends_at: date(a.access_ends_at) };
      return account.can_turn_on === (account.reasons.length === 0) ? account : wrong();
    }),
    waiting: list(o.waiting, item => { const w = object(item); return { ...post(w), planned_for: date(w.planned_for), right_away: yes(w.right_away), problem: maybe(w.problem), warnings: list(w.warnings, given => { const warning = object(given); return { code: text(warning.code), text: text(warning.text) }; }) }; }),
    waiting_total: count(o.waiting_total), started: list(o.started, post), list_token: text(o.list_token),
  };
}
export function decodeTurned(v: unknown): Turned {
  const o = object(v);
  return { ...decodePosting(v), queued: list(o.queued ?? [], text), held_back: list(o.held_back ?? [], text) };
}

export const readPosting = async (signal?: AbortSignal) =>
  decodePosting((await api.get('/admin/social/posting', { signal, headers: { 'Cache-Control': 'no-store' } })).data);

export const postingPaths = { on: '/posting/on', off: '/posting/off', send: '/posting/send' } as const;
export type PostingCommand = keyof typeof postingPaths;
