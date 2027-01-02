import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api/axios';
import { useAdmin } from '@/lib/auth/admin';
import { useAuth } from '@/lib/auth/AuthProvider';
import { object, text } from './audit';

const KINDS = ['see', 'delete'] as const;
const COVERS = ['account', 'sign_up', 'messages'] as const;
const STATES = ['needs_second', 'unfinished', 'to_answer', 'done', 'answered', 'dropped'] as const;
export type Covers = (typeof COVERS)[number];

export interface DataRequest {
  id: string;
  kind: (typeof KINDS)[number];
  covers: Covers[];
  state: (typeof STATES)[number];
  asked_on: string | null;
  added_at: string;
  added_by_you: boolean;
  finished_at: string | null;
  hidden_address: string | null;
  /** Only on the request itself */
  address?: string | null;
}

export interface NewRequest { email: string; kind: DataRequest['kind']; covers: Covers[]; asked_on: string }

function oneOf<T extends string>(words: readonly T[], value: unknown): T {
  if (!words.includes(value as T)) throw new Error('Invalid admin answer');
  return value as T;
}
const maybe = (value: unknown) => value === null ? null : text(value, 320);

export function readRequest(value: unknown): DataRequest {
  const one = object(value);
  if (!Array.isArray(one.covers) || typeof one.added_by_you !== 'boolean') throw new Error('Invalid admin answer');
  return {
    id: text(one.id), kind: oneOf(KINDS, one.kind), covers: one.covers.map(part => oneOf(COVERS, part)), state: oneOf(STATES, one.state),
    asked_on: maybe(one.asked_on), added_at: text(one.added_at), added_by_you: one.added_by_you, finished_at: maybe(one.finished_at),
    hidden_address: maybe(one.hidden_address), ...('address' in one && { address: maybe(one.address) }),
  };
}

const ROOT = '/admin/users/requests';

function useReader() {
  const { isAdmin } = useAdmin();
  const { user } = useAuth();
  return { id: user?.id, on: isAdmin && !!user?.id };
}

export function useDataRequests() {
  const reader = useReader();
  return useQuery({
    queryKey: ['admin', 'data-requests', reader.id], enabled: reader.on, retry: false,
    queryFn: async ({ signal }) => {
      const { requests, messages } = object((await api.get(ROOT, { signal })).data);
      if (!Array.isArray(requests) || typeof messages !== 'boolean') throw new Error('Invalid admin answer');
      return { requests: requests.map(readRequest), messages };
    },
  });
}

/** One request with the address in full. Forgotten as soon as it is closed. */
export function useDataRequest(id: string | null) {
  const reader = useReader();
  return useQuery({
    queryKey: ['admin', 'data-requests', reader.id, id], enabled: reader.on && !!id, retry: false, gcTime: 0,
    queryFn: async ({ signal }) => readRequest((await api.get(`${ROOT}/${id}`, { signal })).data),
  });
}

export type Step =
  | { step: 'add'; request: NewRequest }
  | { step: 'agree' | 'finish' | 'copy' | 'answered' | 'dropped'; id: string };

/** Saves what we hold as a file, to send to the person who asked. */
function saveCopy(held: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(held, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'auditgava-what-we-hold.json';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function useRequestStep() {
  const again = useQueryClient();
  const reader = useReader();
  return useMutation({
    mutationFn: async (next: Step) => {
      if (next.step === 'add') return void readRequest((await api.post(ROOT, next.request)).data);
      const close = next.step === 'answered' || next.step === 'dropped';
      const { data } = await api.post(`${ROOT}/${next.id}/${close ? 'close' : next.step}`, close ? { how: next.step } : {});
      if (next.step === 'copy') saveCopy(object(data));
      else if (object(data).ok !== true) throw new Error('Invalid admin answer');
    },
    onSettled: () => again.invalidateQueries({ queryKey: ['admin', 'data-requests', reader.id] }),
  });
}
