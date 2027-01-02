import { cloneElement, type ReactElement } from 'react';
import { act, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

export const ME = '22222222-2222-4222-8222-222222222222';
export const OTHER = '11111111-1111-4111-8111-111111111111';
export const person = (more: object = {}) => ({
  id: OTHER, email: 'reader@example.invalid', display_name: null, roles: ['citizen'], created_at: '2026-04-01T09:00:00Z',
  last_sign_in_at: null, email_confirmed: true, banned_until: null, ...more,
});
export const me = (more: object = {}) => person({ id: ME, email: 'owner@example.invalid', roles: ['admin'], created_at: '2026-03-05T09:00:00Z', ...more });
export const listOf = (...users: object[]) => ({ users, total: users.length, page: 1, page_size: 20, has_more: false });

export const refused = (status: number, detail: string) => Object.assign(new Error('refused'), { response: { status, data: { detail } } });

/** jsdom has no dialogs. */
export function dialogs() {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
}

export function show(node: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 }, mutations: { retry: false } } });
  const tree = () => <QueryClientProvider client={client}>{cloneElement(node)}</QueryClientProvider>;
  const view = render(tree());
  return { ...view, client, again: () => view.rerender(tree()) };
}
export const settle = () => act(async () => { await new Promise(done => setTimeout(done, 20)); });
