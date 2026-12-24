import { isAxiosError } from 'axios';
import { notFound } from 'next/navigation';
import { GROUP_WORDS } from '@/data/pages/audits';
import { MINISTRY_GROUPS } from '@/data/pages/ministries';
import { getNationalVerdicts } from '@/lib/api/auditRecords';
import { getPlaceName } from '@/lib/api/ministries';
import { COUNTIES } from './places';

const WAIT = 4000;

/**
 * Old audit addresses carry our database's id for a place, and new ones carry
 * its name. An id we don't know is a page that doesn't exist. When the server
 * can't tell us, the reader gets the page they can choose from.
 */
async function nameOf(kind: 'ministry' | 'county', id: string): Promise<string | null> {
  const known = /^[1-9][0-9]{0,9}$/.test(id) && Number(id) <= 2_147_483_647;
  if (!known) notFound();
  let name: string | null;
  try {
    name = await getPlaceName(kind, Number(id), AbortSignal.timeout(WAIT));
  } catch (error) {
    if (!isAxiosError(error) || error.response?.status !== 404) return null;
    name = null;
  }
  if (!name) notFound();
  return name;
}

/** "Tharaka-Nithi County" is "Tharaka Nithi" on our pages. */
const letters = (name: string) => name.toLowerCase().replace(/ county$/, '').replace(/[^a-z]/g, '');

export async function countyAddress(id: string): Promise<string> {
  const name = await nameOf('county', id);
  return COUNTIES.find(county => name && letters(county.name) === letters(name))?.href ?? '/audits';
}

/** The auditor reports on departments, not on a "Ministry of Health". Its group holds them, when only one group fits the name. */
function groupOf(ministry: string): string | undefined {
  const words = ` ${ministry.toLowerCase().replace(/[^a-z]+/g, ' ')} `;
  const fits = MINISTRY_GROUPS.filter(({ slug, name }) => [...name.en.split(/, | and /), ...GROUP_WORDS[slug].map(({ en }) => en)]
    .some(known => words.includes(` ${known.toLowerCase()} `)));
  return fits.length === 1 ? fits[0].slug : undefined;
}

export async function ministryAddress(id: string): Promise<string> {
  const name = await nameOf('ministry', id);
  if (!name) return '/audits/ministries';
  const answer = await getNationalVerdicts({}, AbortSignal.timeout(WAIT)).catch(() => null);
  const account = answer?.accounts.find(item => item.name === name);
  if (account?.group && account.id) return `/audits/ministries/${account.group}?office=${encodeURIComponent(account.id)}`;
  const group = groupOf(name);
  return group ? `/audits/ministries/${group}` : '/audits/ministries';
}
