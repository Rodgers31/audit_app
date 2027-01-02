import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Reason } from '@/components/admin/kit';
import api from '@/lib/api/axios';
import { useAdmin } from '@/lib/auth/admin';
import { useAuth } from '@/lib/auth/AuthProvider';
import { count, object, text } from './audit';

/* ── Reports the owner hands in: /api/v1/admin/reports ── */

const STATES = ['asked', 'here', 'refused', 'late', 'gone'] as const;
const KINDS = ['county', 'national'] as const;
const PARTS = ['', 'Q1', 'H1', '9M'] as const;
export type Part = (typeof PARTS)[number];

export interface AddedFile {
  id: string; sha256: string; bytes: number; address: string; state: (typeof STATES)[number];
  /** Why it was refused */
  reason: Reason | null;
  asked_at: string; kind: (typeof KINDS)[number]; year: string; part: Part;
  /** One of the files a fix of its own waits for. It never goes on the site from here. */
  wanted: boolean;
  /** The sources that read this report. Not `ready`: they can't take a file yet. */
  uses: { source: string; ready: boolean; loaded: boolean }[];
  /** Its newest check or load, unless that was put back since */
  run: { id: string; source: string } | null;
}
export interface WaitedFor {
  /** The fingerprint of a file a fix waits for, or else the source that keeps missing */
  wanted: string | null; source: string | null;
  year: string | null; part: Part | null; page: string;
  /** How many of the last seven nights it missed */
  missed: number | null; ready: boolean; have: boolean;
}
export interface Use { source: string; /** `null`: a full year or a part of one */ full_year: boolean | null; ready: boolean }
export interface Reports {
  /** Why nothing can be added now */
  why_not: Reason | null;
  most_bytes: number; waiting: WaitedFor[]; files: AddedFile[]; uses: Use[];
  /** The sources the next night won't read. `null` when that can't be told. */
  switched_off: string[] | null;
}
export interface Upload { url: string; headers: Record<string, string>; until: string }

const bad = () => new Error('Invalid admin answer');
const orNull = <T,>(value: unknown, read: (value: unknown) => T): T | null => value === null ? null : read(value);
const words = (value: unknown) => text(value, 2000);
const yes = (value: unknown): boolean => { if (typeof value !== 'boolean') throw bad(); return value; };
const list = <T,>(value: unknown, read: (value: unknown) => T): T[] => { if (!Array.isArray(value)) throw bad(); return value.map(read); };
const oneOf = <T extends string>(choices: readonly T[]) => (value: unknown): T => { if (!choices.includes(value as T)) throw bad(); return value as T; };
const readReason = (value: unknown): Reason => { const given = object(value); return { code: words(given.code), text: words(given.text) }; };
const https = (value: unknown): string => { const given = text(value, 4000); if (!given.startsWith('https://')) throw bad(); return given; };

export function readFile(value: unknown): AddedFile {
  const row = object(value);
  return {
    id: words(row.id), sha256: words(row.sha256), bytes: count(row.bytes), address: https(row.address), state: oneOf(STATES)(row.state), reason: orNull(row.reason, readReason),
    asked_at: words(row.asked_at), kind: oneOf(KINDS)(row.kind), year: words(row.year), part: oneOf(PARTS)(row.part), wanted: yes(row.wanted),
    uses: list(row.uses, one => { const use = object(one); return { source: words(use.source), ready: yes(use.ready), loaded: yes(use.loaded) }; }),
    run: orNull(row.run, one => { const run = object(one); return { id: words(run.id), source: words(run.source) }; }),
  };
}

export function readReports(value: unknown): Reports {
  const row = object(value);
  return {
    why_not: orNull(row.why_not, readReason), most_bytes: count(row.most_bytes), files: list(row.files, readFile), switched_off: orNull(row.switched_off, given => list(given, words)),
    waiting: list(row.waiting, one => {
      const item = object(one);
      return { wanted: orNull(item.wanted, words), source: orNull(item.source, words), year: orNull(item.year, words), part: orNull(item.part, oneOf(PARTS)), page: https(item.page), missed: orNull(item.missed, count), ready: yes(item.ready), have: yes(item.have) };
    }),
    uses: list(row.uses, one => { const use = object(one); return { source: words(use.source), full_year: orNull(use.full_year, yes), ready: yes(use.ready) }; }),
  };
}

const KEY = ['admin', 'reports'];

/** What we wait for, what can be added, and what was. `enabled` is for a page that only sometimes needs it. */
export function useReports(enabled = true) {
  const { isAdmin } = useAdmin();
  const { user } = useAuth();
  return useQuery({
    queryKey: [...KEY, user?.id], enabled: enabled && isAdmin && !!user?.id,
    // Data, a source and Today wait for it before they draw, so a failure is told at once.
    retry: false,
    queryFn: async ({ signal }) => readReports((await api.get('/admin/reports', { signal })).data),
  });
}

/** Can the owner hand in a report for this source today? */
export const takesFile = (reports: Pick<Reports, 'uses'> | undefined, source: string) => !!reports?.uses.some(use => use.source === source && use.ready);

/* ── Sending one ── */

/** What stopped it, in words the page can show. */
export class CantAdd extends Error {}

const hex = (bytes: ArrayBuffer) => Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');

export interface Chosen { file: File; sha256: string }

/** Looked at on the owner's own computer, before anything is sent. */
export async function choose(file: File, most: number): Promise<Chosen> {
  if (file.size > most) throw new CantAdd(`That file is bigger than ${Math.floor(most / 1024 / 1024)} MB, and we can’t read one that big.`);
  const body = await file.arrayBuffer().catch(() => { throw new CantAdd('Your browser couldn’t open that file. Choose it again.'); });
  if (!new TextDecoder('latin1').decode(body.slice(0, 5)).startsWith('%PDF-')) throw new CantAdd('That isn’t a PDF. Nothing was added.');
  return { file, sha256: hex(await crypto.subtle.digest('SHA-256', body)) };
}

/** Straight from this browser to the private store. It never passes through our server. */
function send(upload: Upload, file: File, onSent: (part: number) => void): Promise<void> {
  return new Promise((done, failed) => {
    const request = new XMLHttpRequest();
    request.open('PUT', upload.url);
    for (const [name, value] of Object.entries(upload.headers)) request.setRequestHeader(name, value);
    request.upload.onprogress = event => { if (event.lengthComputable) onSent(event.loaded / event.total); };
    // 412: it is there already. The server looks at what is there in any case.
    request.onload = () => request.status === 200 || request.status === 412 ? done() : failed(new CantAdd('The private place for reports didn’t take the file. Add it again.'));
    request.onerror = () => failed(new CantAdd('The file didn’t get through. Look at your connection, then add it again.'));
    request.send(file);
  });
}

function readUpload(value: unknown): Upload {
  const row = object(value), headers = object(row.headers);
  return { url: https(row.url), headers: Object.fromEntries(Object.entries(headers).map(([name, value]) => [name, words(value)])), until: words(row.until) };
}

/** Ask for a link, send the file, and have the server look at what arrived. */
export function useAddReport(onSent: (part: number) => void) {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: async ({ file, sha256, address }: Chosen & { address?: string }): Promise<AddedFile> => {
      const answer = object((await api.post('/admin/reports', { sha256, bytes: file.size, ...(address && { address }) })).data);
      const asked = readFile(answer.file), upload = orNull(answer.upload, readUpload);
      if (!upload) return asked;
      await send(upload, file, onSent);
      return arrived(asked.id);
    },
    onSettled: () => queries.invalidateQueries({ queryKey: KEY }),
  });
}

const at = (id: string, what: string) => `/admin/reports/${encodeURIComponent(id)}/${what}`;
async function arrived(id: string): Promise<AddedFile> {
  const file = readFile((await api.post(at(id, 'arrived'), {})).data);
  if (file.state === 'refused') throw new CantAdd(file.reason?.text ?? 'We didn’t take that file. Nothing was added.');
  return file;
}

/** For one that was being sent when its page was closed. */
export function useArrived() {
  const queries = useQueryClient();
  return useMutation({ mutationFn: arrived, onSettled: () => queries.invalidateQueries({ queryKey: KEY }) });
}

/** It is really deleted. */
export function useThrowAway() {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => readFile((await api.post(at(id, 'throw-away'), {})).data),
    onSettled: () => queries.invalidateQueries({ queryKey: KEY }),
  });
}

/* ── In plain words ── */

const PART_WORDS: Record<Part, string> = { '': 'the full year', Q1: 'the first three months', H1: 'the first half', '9M': 'the first nine months' };
export const partSaid = (part: Part) => PART_WORDS[part];
