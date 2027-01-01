import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api/axios';
import { useAdmin } from '@/lib/auth/admin';
import { useAuth } from '@/lib/auth/AuthProvider';
import { count, object } from './audit';
import { parseRoleAck, parseUserAck, parseUserDetail, parseUserList, userError, type UserSummary } from './users';

export const PEOPLE_PER_PAGE = 20;
const ROOT = '/admin/users';

/** The admin who is reading. Every private answer is kept under their own number. */
function useReader() {
  const { isAdmin } = useAdmin();
  const { user } = useAuth();
  return { id: user?.id, on: isAdmin && !!user?.id };
}

const findPeople = async (q: string, page: number, signal?: AbortSignal) =>
  parseUserList((await api.get(ROOT, { params: { page, page_size: PEOPLE_PER_PAGE, ...(q && { q }) }, signal })).data, page, PEOPLE_PER_PAGE);

export function usePeople(q: string, page: number) {
  const reader = useReader();
  return useQuery({
    queryKey: ['admin', 'people', reader.id, 'list', q, page], enabled: reader.on, retry: false,
    queryFn: ({ signal }) => findPeople(q, page, signal),
  });
}

/** One person who isn't on the page of the list being shown. */
export function usePerson(id: string | null) {
  const reader = useReader();
  return useQuery({
    queryKey: ['admin', 'people', reader.id, 'one', id], enabled: reader.on && !!id, retry: false,
    queryFn: async ({ signal }) => parseUserDetail((await api.get(`${ROOT}/${encodeURIComponent(id!)}`, { signal })).data, id!) as UserSummary,
  });
}

/** How many can open the admin. */
export function useAdminCount() {
  const reader = useReader();
  return useQuery({
    queryKey: ['admin', 'people', reader.id, 'admins'], enabled: reader.on, retry: false,
    queryFn: async ({ signal }) => count(object((await api.get(`${ROOT}/stats`, { signal })).data).admin_users),
  });
}

export const isAdmin = (person: UserSummary) => person.roles.includes('admin');

/** Whether the history kept it. The thing itself was done either way. */
export interface Done { recorded: boolean }

async function setAdmin(person: UserSummary, admin: boolean): Promise<Done> {
  const others = person.roles.filter(role => role !== 'admin');
  const roles = admin ? [...others, 'admin'] : others.length ? others : ['citizen'];
  return { recorded: parseRoleAck((await api.patch(`${ROOT}/${person.id}/roles`, { roles })).data, person.id, roles).audit_recorded };
}

/** A sentence for the person who typed the address. */
export class CannotAdd extends Error {}

/** Gives an account that already exists the admin role. */
async function addAdmin(typed: string): Promise<Done> {
  const email = typed.trim().toLowerCase();
  for (let page = 1, more = true; more; page++) {
    const found = await findPeople(email, page);
    const person = found.users.find(user => user.email?.toLowerCase() === email);
    if (person) {
      if (isAdmin(person)) throw new CannotAdd('They’re already an admin.');
      if (!person.email_confirmed) throw new CannotAdd('They signed up but haven’t confirmed their email yet. Ask them to open the link we sent.');
      return setAdmin(person, true);
    }
    more = found.has_more;
  }
  throw new CannotAdd('Nobody has signed up with that email. Ask them to sign up first.');
}

export type Change =
  | { what: 'role'; person: UserSummary; admin: boolean }
  | { what: 'add'; email: string }
  | { what: 'link'; person: UserSummary }
  | { what: 'delete'; person: UserSummary };

/** Every change to a person. The list is read again afterwards, whether or not it worked. */
export function useChangePerson() {
  const again = useQueryClient();
  const reader = useReader();
  return useMutation({
    mutationFn: async (change: Change): Promise<Done> => {
      if (change.what === 'role') return setAdmin(change.person, change.admin);
      if (change.what === 'add') return addAdmin(change.email);
      const { id, email } = change.person;
      const answer = change.what === 'link'
        ? parseUserAck((await api.post(`${ROOT}/${id}/send-reset`, {})).data, email ?? undefined)
        : parseUserAck((await api.delete(`${ROOT}/${id}`)).data);
      return { recorded: answer.audit_recorded };
    },
    onSettled: () => again.invalidateQueries({ queryKey: ['admin', 'people', reader.id] }),
  });
}

/** What to say when it didn't work. The server's own sentence only when it is about what was asked. */
export function whyNot(error: unknown, otherwise: string): string {
  if (error instanceof CannotAdd) return error.message;
  const status = (error as { response?: { status?: number } } | null)?.response?.status;
  return status === 400 || status === 404 || status === 409 ? userError(error, otherwise) : otherwise;
}
