import React from 'react';
import { renderToString } from 'react-dom/server.node';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Overview from '@/app/admin/page';
import Run from '@/app/admin/data/run/[source]/page';

let mockPathname = '/admin';
jest.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({ source: 'counties_budget' }),
  useRouter: () => ({ replace: jest.fn(), back: jest.fn() }),
}));
jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: () => ({
  user: { id: 'inert-admin', roles: ['admin'] }, authUser: { id: 'inert-admin' },
  isAuthenticated: true, isLoading: false,
}) }));
jest.mock('@/lib/api/axios', () => ({ __esModule: true, default: { get: jest.fn() } }));

// Use actual Framer Motion, PageShell and route components. Other page tests
// replace motion with plain elements and cannot observe hidden first frames.
function firstFrame(path: string, page: React.ReactNode) {
  mockPathname = path;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const html = renderToString(<QueryClientProvider client={client}>{page}</QueryClientProvider>);
  client.clear();
  return new DOMParser().parseFromString(html, 'text/html');
}

function expectPainted(element: Element | null) {
  expect(element).not.toBeNull();
  for (let current = element; current; current = current.parentElement) {
    expect((current as HTMLElement).style.opacity).not.toBe('0');
    expect((current as HTMLElement).style.transform).not.toMatch(/translateY\((?!0px)/);
  }
}

test('every box of Today is there at the first frame after access is verified', () => {
  const document = firstFrame('/admin', <Overview />);
  const boxes = Array.from(document.querySelectorAll('h2'));
  expect(boxes.map(box => box.textContent)).toEqual(['Last night’s load', 'Waiting for you', 'Is the site OK?', 'Posts', 'Readers']);
  boxes.forEach(expectPainted);
});

test('the run page is there at the first frame, with its title', () => {
  const document = firstFrame('/admin/data/run/counties_budget', <Run />);
  expect(document.querySelector('h1')?.textContent).toBe('Run county budgets now');
  expectPainted(document.querySelector('h1'));
  expectPainted(document.querySelector('[role="status"]'));
});
