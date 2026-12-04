import { act, render, screen, waitFor } from '@testing-library/react';
import { CorrectionsAvailability, useCorrectionsAvailable } from '@/components/corrections/CorrectionsAvailability';
import { builtCorrectionsTransport, correctionsTransport } from '@/app/corrections/draft-mode';
import { readBackendCorrectionsAvailability, readCorrectionsAvailability } from '@/lib/api/corrections';

jest.mock('@/lib/api/corrections', () => ({
  get correctionsUiEnabled() { return process.env.NEXT_PUBLIC_AUDITGAVA_CORRECTIONS_ENABLED === 'true'; },
  readBackendCorrectionsAvailability: jest.fn(),
  readCorrectionsAvailability: jest.fn(),
}));

const publicFlag = 'NEXT_PUBLIC_AUDITGAVA_CORRECTIONS_ENABLED';
const runtimeFlag = 'AUDITGAVA_CORRECTIONS_ENABLED';
const readAvailability = jest.mocked(readCorrectionsAvailability);
const readBackend = jest.mocked(readBackendCorrectionsAvailability);

function NavigationLink() {
  return useCorrectionsAvailable()
    ? <a href='/corrections'>Report an error or reply</a>
    : <a href='mailto:auditgava@gmail.com'>Email AuditGava</a>;
}

function setFlag(name: string, flag: boolean) {
  if (flag) process.env[name] = 'true';
  else delete process.env[name];
}

afterEach(() => {
  delete process.env[publicFlag];
  delete process.env[runtimeFlag];
  jest.resetAllMocks();
});

test.each([[false, false], [true, false], [false, true]])(
  'keeps paths and links dark with build=%s and runtime=%s',
  async (build, runtime) => {
    setFlag(publicFlag, build);
    setFlag(runtimeFlag, runtime);
    const transport = builtCorrectionsTransport();
    expect(transport).toBe(build ? 'live' : null);
    await expect(correctionsTransport()).resolves.toBeNull();
    readAvailability.mockResolvedValue(false);
    render(<CorrectionsAvailability transport={transport}><NavigationLink /></CorrectionsAvailability>);
    if (build) await waitFor(() => expect(readAvailability).toHaveBeenCalledTimes(1));
    else expect(readAvailability).not.toHaveBeenCalled();
    expect(readBackend).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: 'Email AuditGava' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Report an error or reply' })).toBeNull();
  },
);

test('does not offer intake if the backend is unavailable with both frontend flags true', async () => {
  setFlag(publicFlag, true);
  setFlag(runtimeFlag, true);
  readBackend.mockResolvedValue(false);
  readAvailability.mockResolvedValue(false);
  await expect(correctionsTransport()).resolves.toBeNull();
  render(<CorrectionsAvailability transport={builtCorrectionsTransport()}><NavigationLink /></CorrectionsAvailability>);
  await waitFor(() => expect(readAvailability).toHaveBeenCalledTimes(1));
  expect(readBackend).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('link', { name: 'Email AuditGava' })).toBeVisible();
});

test('only admission offers intake and it returns to email when readiness is lost', async () => {
  setFlag(publicFlag, true);
  setFlag(runtimeFlag, true);
  readBackend.mockResolvedValue(true);
  readAvailability.mockResolvedValue(true);
  await expect(correctionsTransport()).resolves.toBe('live');
  render(<CorrectionsAvailability transport={builtCorrectionsTransport()}><NavigationLink /></CorrectionsAvailability>);
  expect(await screen.findByRole('link', { name: 'Report an error or reply' })).toBeVisible();

  readAvailability.mockResolvedValue(false);
  act(() => window.dispatchEvent(new Event('focus')));
  expect(await screen.findByRole('link', { name: 'Email AuditGava' })).toBeVisible();
});
