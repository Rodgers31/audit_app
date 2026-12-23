import { metadata } from '@/app/counties/page';

jest.mock('@/app/counties/CountiesPageClient', () => ({ __esModule: true, default: () => null }));
jest.mock('next/cache', () => ({ unstable_cache: (read: unknown) => read }));
jest.mock('next/server', () => ({ connection: jest.fn() }));

it('says where the county figures come from and calls none of them an estimate', () => {
  const description = metadata.description ?? '';
  expect(description).not.toMatch(/modelled|estimate|formula|CRA/i);
  // County debt has no source this page can show, so nothing is claimed about it.
  expect(description).not.toMatch(/debt/i);
  expect(description).toContain('Controller of Budget');
  expect(description).toContain('Office of the Auditor-General');
});
