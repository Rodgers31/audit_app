import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api/axios';
import { useAdmin } from '@/lib/auth/admin';
import { useAuth } from '@/lib/auth/AuthProvider';
import { count, object, text } from './audit';

const DECIDED = ['they_right', 'we_right', 'no_figure'] as const;
const STATES = ['new', ...DECIDED] as const;
const SENDERS = ['reader', 'ministry', 'county', 'office'] as const;
const ANSWERS = ['none', 'unconfirmed', 'sent'] as const;
export type Verdict = (typeof DECIDED)[number];
export type Sender = (typeof SENDERS)[number];
export const PAGE_SIZE = 20;

/** What the server's side needs before readers can report anything. The website's own setting is told apart. */
export interface Setup { tables: boolean; email: boolean; server: boolean; kept_days: number }
export interface MistakeRow {
  id: string;
  title: string;
  state: (typeof STATES)[number];
  /** `null` once it has been deleted */
  message: string | null;
  sender: Sender;
  received_at: string;
  started: boolean;
}
/** `total` is `null` while there are no tables: that isn't the same as none. */
export interface MistakeList { setup: Setup; total: number | null; mistakes: MistakeRow[] }
/** What the admin writes. An empty box is `null`. */
export interface Work {
  verdict: Verdict | null;
  figure: string | null;
  report_says: string | null;
  public_summary: string | null;
  named_body: string | null;
  answer: string | null;
}
export interface SiteFigure { name: string; says: string; report_url: string | null }
export interface Mistake extends MistakeRow {
  page: string;
  left_email: boolean;
  organisation: string | null;
  link: string | null;
  revision: number;
  saved_at: string | null;
  work: Work;
  /** `null` when it can't be read right now */
  on_the_site: SiteFigure[] | null;
  email: { subject: string; before: string; after: string };
  done: { at: string; published: boolean; answer: (typeof ANSWERS)[number]; site_says: string | null } | null;
  setup: Setup;
}

const wrong = () => new Error('Invalid admin answer');
function oneOf<T extends string>(words: readonly T[], value: unknown): T {
  if (!words.includes(value as T)) throw wrong();
  return value as T;
}
function yes(value: unknown): boolean {
  if (typeof value !== 'boolean') throw wrong();
  return value;
}
const maybe = (value: unknown, limit = 5000) => value === null ? null : text(value, limit);

function readSetup(value: unknown): Setup {
  const setup = object(value);
  return { tables: yes(setup.tables), email: yes(setup.email), server: yes(setup.server), kept_days: count(setup.kept_days) };
}

function readRow(value: unknown): MistakeRow {
  const row = object(value);
  return {
    id: text(row.id, 36), title: text(row.title, 300), state: oneOf(STATES, row.state), message: maybe(row.message),
    sender: oneOf(SENDERS, row.sender), received_at: text(row.received_at, 40), started: yes(row.started),
  };
}

/** Refuses an answer that isn't the promised shape, so a page never shows a wrong count or an empty list by mistake. */
export function readMistakes(value: unknown): MistakeList {
  const answer = object(value);
  if (!Array.isArray(answer.mistakes)) throw wrong();
  return { setup: readSetup(answer.setup), total: answer.total === null ? null : count(answer.total), mistakes: answer.mistakes.map(readRow) };
}

export function readMistake(value: unknown): Mistake {
  const one = object(value), work = object(one.work), email = object(one.email);
  if (one.on_the_site !== null && !Array.isArray(one.on_the_site)) throw wrong();
  const done = one.done === null ? null : object(one.done);
  return {
    ...readRow(value), page: text(one.page, 2048), left_email: yes(one.left_email), organisation: maybe(one.organisation, 200),
    link: maybe(one.link, 2048), revision: count(one.revision), saved_at: maybe(one.saved_at, 40),
    work: {
      verdict: work.verdict === null ? null : oneOf(DECIDED, work.verdict),
      figure: maybe(work.figure, 200), report_says: maybe(work.report_says, 200), public_summary: maybe(work.public_summary),
      named_body: maybe(work.named_body, 200), answer: maybe(work.answer),
    },
    on_the_site: one.on_the_site && (one.on_the_site as unknown[]).map(value => {
      const figure = object(value), report = maybe(figure.report_url, 4096);
      if (report !== null && !/^https?:\/\//.test(report)) throw wrong();
      return { name: text(figure.name, 200), says: text(figure.says, 200), report_url: report };
    }),
    email: { subject: text(email.subject, 200), before: text(email.before, 600), after: text(email.after, 300) },
    done: done && { at: text(done.at, 40), published: yes(done.published), answer: oneOf(ANSWERS, done.answer), site_says: maybe(done.site_says, 200) },
    setup: readSetup(one.setup),
  };
}

const ROOT = '/admin/mistakes';

function useReader() {
  const { isAdmin } = useAdmin();
  const { user } = useAuth();
  return { id: user?.id, on: isAdmin && !!user?.id };
}

export function useMistakes(done: boolean, offset: number) {
  const reader = useReader();
  return useQuery({
    queryKey: ['admin', 'mistakes', reader.id, 'list', done, offset], enabled: reader.on, retry: false,
    // While another list loads, the last answer still says what is set up. Its rows are not shown.
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) => readMistakes((await api.get(ROOT, { signal, params: { done, offset, limit: PAGE_SIZE } })).data),
  });
}

/** One report. Forgotten as soon as it is closed, and not read again while the admin writes. */
export function useMistake(id: string) {
  const reader = useReader();
  return useQuery({
    queryKey: ['admin', 'mistakes', reader.id, 'one', id], enabled: reader.on, retry: false, gcTime: 0,
    staleTime: Infinity, refetchOnWindowFocus: false, refetchOnReconnect: false,
    queryFn: async ({ signal }) => readMistake((await api.get(`${ROOT}/${id}`, { signal })).data),
  });
}

/** Shows the reader's address. The server writes that down first. */
export function useOpenEmail(id: string) {
  return useMutation({ mutationFn: async () => text(object((await api.post(`${ROOT}/${id}/email`)).data).email, 320) });
}

/** `save` keeps it for later. `finish` publishes and sends, and can't be undone. */
export function useMistakeStep(id: string) {
  const client = useQueryClient();
  const reader = useReader();
  return useMutation({
    mutationFn: async ({ step, revision, work }: { step: 'save' | 'finish'; revision: number; work: Work }) => {
      const body = { revision, work };
      return readMistake((await (step === 'save' ? api.put(`${ROOT}/${id}`, body) : api.post(`${ROOT}/${id}/finish`, body))).data);
    },
    onSuccess: saved => {
      client.setQueryData(['admin', 'mistakes', reader.id, 'one', id], saved);
      void client.invalidateQueries({ queryKey: ['admin', 'mistakes', reader.id, 'list'] });
      void client.invalidateQueries({ queryKey: ['admin', 'waiting'] });
    },
  });
}

/** The one word the server gives for why not, or `null`. */
export function whyNot(error: unknown): string | null {
  const detail = (error as { response?: { data?: { detail?: unknown } } } | null)?.response?.data?.detail;
  return typeof detail === 'string' ? detail : null;
}

/* ── In words ── */

export const SAID_BY: Record<Sender, string> = {
  reader: 'A reader', ministry: 'A reply from the ministry itself', county: 'A reply from the county itself', office: 'A reply from the office itself',
};
export const VERDICTS: Record<Verdict, string> = { they_right: 'They were right', we_right: 'We were right', no_figure: 'Not about a figure' };

/** "2 January", or with the year when it isn't this one. */
export function day(at: string, now = new Date()): string {
  const when = new Date(at);
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', ...(when.getFullYear() !== now.getFullYear() && { year: 'numeric' }) }).format(when);
}

/** "10:14 am" */
export const clock = (at: string) => new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' }).format(new Date(at)).toLowerCase().replace(/\s/g, ' ');
