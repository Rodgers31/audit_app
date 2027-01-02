import { act, render, screen, waitFor } from '@testing-library/react';
import { usePathname } from 'next/navigation';
import { builtCorrectionsTransport, openForm } from '@/app/corrections/draft-mode';
import { GET } from '@/app/api/corrections/availability/route';
import Footer from '@/components/Footer';
import { CorrectionsAvailability } from '@/components/corrections/CorrectionsAvailability';
import CorrectionsPage from '@/components/corrections/CorrectionsPage';
import { readBackendCorrectionsAvailability, readCorrectionsAvailability, readCorrectionsLog } from '@/lib/api/corrections';

jest.mock('@/lib/api/corrections', () => ({
  get correctionsUiEnabled() { return process.env.NEXT_PUBLIC_AUDITGAVA_CORRECTIONS_ENABLED === 'true'; },
  correctionsPageSize: 50,
  readBackendCorrectionsAvailability: jest.fn(), readCorrectionsAvailability: jest.fn(), readCorrectionsLog: jest.fn(),
}));
jest.mock('next/navigation', () => ({ usePathname: jest.fn() }));

const publicFlag = 'NEXT_PUBLIC_AUDITGAVA_CORRECTIONS_ENABLED', runtimeFlag = 'AUDITGAVA_CORRECTIONS_ENABLED';
const readAvailability = jest.mocked(readCorrectionsAvailability), readBackend = jest.mocked(readBackendCorrectionsAvailability);
const OPEN = { keptDays: 90 };
const setFlag = (name: string, on: boolean) => { if (on) process.env[name] = 'true'; else delete process.env[name]; };
const site = () => render(<CorrectionsAvailability transport={builtCorrectionsTransport()}><Footer /></CorrectionsAvailability>);
const reportLink = () => screen.queryByRole('link', { name: 'Report a mistake' });

beforeAll(() => { global.Response = { json: (body: unknown, init: ResponseInit) => ({ status: init.status, json: async () => body }) } as unknown as typeof Response; });
beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(usePathname).mockReturnValue('/debt');
  jest.mocked(readCorrectionsLog).mockResolvedValue([]);
});
afterEach(() => { setFlag(publicFlag, false); setFlag(runtimeFlag, false); window.history.replaceState(null, '', '/'); });

test.each([[false, false], [true, false], [false, true]])('no form and no link with the built setting %s and the running one %s', async (built, running) => {
  setFlag(publicFlag, built); setFlag(runtimeFlag, running);
  readBackend.mockResolvedValue(OPEN);
  readAvailability.mockResolvedValue(null);
  await expect(openForm()).resolves.toBeNull();
  expect(readBackend).not.toHaveBeenCalled();
  expect((await GET()).status).toBe(404);
  site();
  if (built) await waitFor(() => expect(readAvailability).toHaveBeenCalledTimes(1));
  else expect(readAvailability).not.toHaveBeenCalled();
  expect(reportLink()).toBeNull();
  expect(screen.getByRole('link', { name: 'auditgava@gmail.com' })).toHaveAttribute('href', 'mailto:auditgava@gmail.com');
});

test('no form while the server doesn’t take reports', async () => {
  setFlag(publicFlag, true); setFlag(runtimeFlag, true);
  readBackend.mockResolvedValue(null);
  await expect(openForm()).resolves.toBeNull();
  render(<CorrectionsPage page='' form={null} />);
  expect(screen.queryByRole('button', { name: 'Send' })).toBeNull();
  expect(screen.getByRole('link', { name: 'Report a wrong figure' })).toHaveAttribute('href', 'mailto:auditgava@gmail.com');
  expect(readCorrectionsLog).not.toHaveBeenCalled();
});

test('the footer of every page leads to the form with the page, the tab and the finding, and the link goes when the form closes', async () => {
  setFlag(publicFlag, true); setFlag(runtimeFlag, true);
  readBackend.mockResolvedValue(OPEN); readAvailability.mockResolvedValue(OPEN);
  await expect(openForm()).resolves.toEqual(OPEN);
  expect(await (await GET()).json()).toEqual({ available: true, kept_days: 90 });
  jest.mocked(usePathname).mockReturnValue('/counties/nairobi-county');
  window.history.replaceState(null, '', '/counties/nairobi-county?tab=auditor&finding=oag%3A033e2aa26aa7%3Ap391%3A792&token=x');
  site();
  await waitFor(() => expect(reportLink()).not.toBeNull());
  act(() => reportLink()!.focus());
  const page = new URL(reportLink()!.getAttribute('href')!, 'https://x.example').searchParams.get('page');
  expect(page).toBe('/counties/nairobi-county?tab=auditor&finding=oag%3A033e2aa26aa7%3Ap391%3A792');

  readAvailability.mockResolvedValue(null);
  act(() => { window.dispatchEvent(new Event('focus')); });
  await waitFor(() => expect(reportLink()).toBeNull());
});

test('on the form itself the link doesn’t empty what was typed', async () => {
  setFlag(publicFlag, true);
  readAvailability.mockResolvedValue(OPEN);
  jest.mocked(usePathname).mockReturnValue('/corrections');
  site();
  await waitFor(() => expect(reportLink()).toHaveAttribute('href', '#corrections-form-title'));
});
