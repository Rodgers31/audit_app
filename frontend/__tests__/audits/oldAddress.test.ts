import { countyAddress, ministryAddress } from '@/app/audits/oldAddress';
import { apiClient } from '@/lib/api/axios';
import { readFileSync } from 'fs';
import { join } from 'path';

jest.mock('@/lib/api/axios', () => ({ apiClient: { get: jest.fn() } }));
jest.mock('next/navigation', () => ({ notFound: () => { throw new Error('not found'); } }));
const get = apiClient.get as jest.Mock;
const verdicts = JSON.parse(readFileSync(join(__dirname, '../fixtures/records/s2-verdicts-national-cut-to-3-accounts.json'), 'utf8'));
const place = (id: number, type: string, canonical_name: string) => ({ entity: { id, type, canonical_name, country: 'Kenya' } });
const answers = (entity: unknown, national: unknown = verdicts) => get.mockImplementation((url: string) => {
  const answer = url.startsWith('/entities/') ? entity : national;
  return answer instanceof Error ? Promise.reject(answer) : Promise.resolve({ data: answer });
});
const refused = (status: number) => Object.assign(new Error('refused'), { isAxiosError: true, response: { status } });
beforeEach(() => get.mockReset());

it.each([
  [24, "Murang'a County", '/counties/Murang%27a?tab=auditor'],
  [31, 'Elgeyo Marakwet County', '/counties/elgeyo-marakwet?tab=auditor'],
  [16, 'Tharaka-Nithi County', '/counties/tharaka-nithi?tab=auditor'],
])('sends county %i, %s, to its own findings', async (id, name, address) => {
  answers(place(id, 'county', name));
  await expect(countyAddress(String(id))).resolves.toBe(address);
});

it('sends an old ministry address to its group’s page with that office chosen', async () => {
  const account = verdicts.accounts[0];
  answers(place(12, 'ministry', account.name));
  await expect(ministryAddress('12')).resolves.toBe(`/audits/ministries/${account.group}?office=${account.id}`);
});

it.each([
  ['Ministry of Health', '/health'], ['Ministry of Water, Sanitation and Irrigation', '/environment-water'], ['Ministry of Roads and Transport', '/energy-roads-ict'],
  ['Ministry of Public Service', ''], ['Ministry of Mining, Blue Economy and Maritime Affairs', ''],
])('sends %s, which the auditor reports on by department, to the group that holds them', async (name, group) => {
  answers(place(1, 'ministry', name));
  await expect(ministryAddress('1')).resolves.toBe(`/audits/ministries${group}`);
});

it('sends an office we can’t place to the list of every ministry', async () => {
  answers(place(12, 'ministry', 'State Department for Nothing We Know'));
  await expect(ministryAddress('12')).resolves.toBe('/audits/ministries');
  answers(place(12, 'ministry', 'State Department for Broadcasting'), refused(404));
  await expect(ministryAddress('12')).resolves.toBe('/audits/ministries');
});

it('still gives a page to choose from when the server doesn’t answer', async () => {
  answers(refused(404));
  await expect(ministryAddress('12')).rejects.toThrow('not found');
  answers(new Error('no answer'));
  await expect(ministryAddress('12')).resolves.toBe('/audits/ministries');
  await expect(countyAddress('12')).resolves.toBe('/audits');
});

it.each(['0', '-1', 'x', '3000000000', '1.5'])('has no page for %s', async id => {
  await expect(ministryAddress(id)).rejects.toThrow('not found');
  await expect(countyAddress(id)).rejects.toThrow('not found');
  expect(get).not.toHaveBeenCalled();
});

it('does not take a county’s id for a ministry', async () => {
  answers(place(3, 'county', 'Nairobi County'));
  await expect(ministryAddress('3')).rejects.toThrow('not found');
});
