import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api/axios';
import { useAdmin } from '@/lib/auth/admin';
import { useAuth } from '@/lib/auth/AuthProvider';
import { object, text } from './audit';
import { healthKey } from './health';

/** The boxes, in the drawn order. */
export const ALERTS = [
  { choice: 'load_not_started', label: 'The night’s load didn’t start' },
  { choice: 'site_down', label: 'The site is down' },
  { choice: 'three_nights', label: 'A source misses three nights in a row', note: 'One bad night fixes itself, so it only goes in the morning note' },
  { choice: 'post_not_out', label: 'A post didn’t go out' },
  { choice: 'mistake_reported', label: 'A reader reports a mistake' },
  { choice: 'post_waiting', label: 'A post has waited a week' },
] as const satisfies readonly { choice: string; label: string; note?: string }[];
export type Choice = (typeof ALERTS)[number]['choice'] | 'morning';
const CHOICES: readonly Choice[] = [...ALERTS.map(alert => alert.choice), 'morning'];

export interface AlertSettings {
  choices: Record<Choice, boolean>;
  time_zone: string;
  /** Why no email can go out, or `null` when they can */
  off: 'switched_off' | 'no_email' | null;
  /** The morning note as it would read now. `null` when it can't be worked out. */
  note: { subject: string; lines: string[] } | null;
}

/** Refuses an answer that isn't the promised shape, so a box is never shown ticked by mistake. */
export function readAlerts(value: unknown): AlertSettings {
  const all = object(value), given = object(all.choices), wrong = () => new Error('Invalid admin answer');
  const choices = Object.fromEntries(CHOICES.map(choice => {
    if (typeof given[choice] !== 'boolean') throw wrong();
    return [choice, given[choice]];
  })) as Record<Choice, boolean>;
  if (all.off !== null && all.off !== 'switched_off' && all.off !== 'no_email') throw wrong();
  let note: AlertSettings['note'] = null;
  if (all.note !== null) {
    const shown = object(all.note);
    if (!Array.isArray(shown.lines)) throw wrong();
    note = { subject: text(shown.subject, 300), lines: shown.lines.map(line => text(line, 600)) };
  }
  return { choices, time_zone: text(all.time_zone, 64), off: all.off, note };
}

const readersZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** The choices, and `save` to change one. A change shows at once, and goes back when it could not be saved. */
export function useAlerts() {
  const { isAdmin } = useAdmin();
  const { user } = useAuth();
  const client = useQueryClient();
  const key = ['admin', 'alerts', user?.id];
  const query = useQuery({
    queryKey: key,
    queryFn: async ({ signal }) => readAlerts((await api.get('/admin/alerts', { signal })).data),
    enabled: isAdmin && !!user?.id,
    staleTime: 30_000,
    retry: 1,
  });
  const change = useMutation({
    mutationFn: async ({ choice, on }: { choice: Choice; on: boolean }) =>
      readAlerts((await api.patch('/admin/alerts', { choice, on, time_zone: readersZone() })).data),
    // One after the other, so two quick clicks arrive in the order they were made.
    scope: { id: 'admin-alerts' },
    onMutate: async ({ choice, on }) => {
      await client.cancelQueries({ queryKey: key });
      client.setQueryData<AlertSettings>(key, old => old && { ...old, choices: { ...old.choices, [choice]: on } });
    },
    onSuccess: saved => {
      if (client.isMutating() <= 1) client.setQueryData(key, saved);
      void client.invalidateQueries({ queryKey: healthKey(user?.id) });
    },
    onError: (_, { choice, on }) => {
      client.setQueryData<AlertSettings>(key, old => old && { ...old, choices: { ...old.choices, [choice]: !on } });
    },
  });
  return { query, change };
}
