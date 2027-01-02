import { useMutation, useQuery } from '@tanstack/react-query';
import api from '@/lib/api/axios';
import { useAdmin } from '@/lib/auth/admin';
import { useAuth } from '@/lib/auth/AuthProvider';
import { count, object, text } from './audit';

export interface SignUp {
  id: number;
  hidden_address: string;
  state: 'confirmed' | 'not_confirmed' | 'left';
  signed_up_at: string | null;
}
export interface SignUps { sign_ups_open: boolean; total: number; newest: SignUp[] }

export function readSignUps(value: unknown): SignUps {
  const answer = object(value);
  if (!Array.isArray(answer.newest) || typeof answer.sign_ups_open !== 'boolean') throw new Error('Invalid admin answer');
  return {
    sign_ups_open: answer.sign_ups_open, total: count(answer.total),
    newest: answer.newest.map(value => {
      const row = object(value);
      if (row.state !== 'confirmed' && row.state !== 'not_confirmed' && row.state !== 'left') throw new Error('Invalid admin answer');
      return { id: count(row.id), hidden_address: text(row.hidden_address, 320), state: row.state, signed_up_at: row.signed_up_at === null ? null : text(row.signed_up_at) };
    }),
  };
}

export function useSignUps() {
  const { isAdmin } = useAdmin();
  const { user } = useAuth();
  return useQuery({
    queryKey: ['admin', 'newsletter', user?.id], enabled: isAdmin && !!user?.id, retry: false,
    queryFn: async ({ signal }) => readSignUps((await api.get('/admin/newsletter', { signal })).data),
  });
}

/** Shows one address in full. The server writes that down first. */
export function useOpenAddress() {
  return useMutation({
    mutationFn: async (id: number) => text(object((await api.post(`/admin/newsletter/${id}/open`)).data).address, 320),
  });
}
