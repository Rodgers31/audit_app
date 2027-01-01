import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { PostRoom } from '@/browser-fixtures/admin-redesign/posts';
import api from '@/lib/api/axios';

/** jsdom has no answers of its own. */
class Answer {
  constructor(private text: string, public status: number) {}
  static json(body: unknown, options?: { status?: number }) { return new Answer(JSON.stringify(body), options?.status ?? 200); }
  async json() { return JSON.parse(this.text); }
}
export function prepare() {
  Object.defineProperty(globalThis, 'Response', { configurable: true, value: Answer });
  globalThis.structuredClone ??= value => JSON.parse(JSON.stringify(value));
  HTMLDialogElement.prototype.showModal = function open() { this.open = true; };
  HTMLDialogElement.prototype.close = function shut() { this.open = false; };
  let next = 0;
  Object.defineProperty(crypto, 'randomUUID', { configurable: true, value: () => `00000000-0000-4000-8000-${String(++next + 500).padStart(12, '0')}` });
}
/** Every question of the page goes to the pretend posts server. The test has to mock `@/lib/api/axios`. */
export function serve(room: PostRoom) {
  const call = async (method: string, path: string, body: unknown, params?: object) => {
    const url = new URL(`http://site.test/api/v1${path}`);
    for (const [key, value] of Object.entries(params ?? {})) if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
    const answer = await room.answer({ url: String(url), method, json: async () => JSON.parse(JSON.stringify(body ?? {})) } as unknown as Request);
    if (answer && answer.status < 400) return { data: await answer.json() };
    throw { isAxiosError: true, response: { status: answer?.status ?? 503, data: { detail: answer ? (await answer.json()).detail : 'Not in the sample' } } };
  };
  (api.get as jest.Mock).mockImplementation((path, options) => call('GET', path, undefined, options?.params));
  (api.post as jest.Mock).mockImplementation((path, body) => call('POST', path, body));
  (api.patch as jest.Mock).mockImplementation((path, body) => call('PATCH', path, body));
}
export const show = (what: React.ReactNode) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 }, mutations: { retry: false } } })}>{what}</QueryClientProvider>);
