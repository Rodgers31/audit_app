import { OFFICE_ORDER, isMinistryGroup, namesOffice, officeOf } from '@/data/pages/ministries';
import type { AuditAccount, AuditVerdict, MinistryGroup } from '@/lib/api/auditRecords';

/** How many office cards, and rows of projects, show before the button for the rest. */
export const FIRST = 4;

export const WORST: Record<AuditVerdict, number> = { unjudged: 0, wrong: 1, parts: 2, clean: 3 };
const badness = ({ verdict }: AuditAccount) => verdict ? WORST[verdict] : 4;

/** An account we haven't counted comes after one with no findings. */
const found = ({ counts }: AuditAccount) => counts?.total ?? -1;

/** The worst verdict first, then the most findings, then the report's own order. */
export function worstFirst(accounts: readonly AuditAccount[]): AuditAccount[] {
  return accounts.map((account, i) => ({ account, i }))
    .sort((a, b) => badness(a.account) - badness(b.account) || found(b.account) - found(a.account) || a.i - b.i)
    .map(({ account }) => account);
}

const biggest = ({ largest_finding }: AuditAccount) => largest_finding?.amount?.kes ?? -1;

/** The worst verdict first, then the biggest amount, so a big sum is never behind the button. Education and Health keep the order they were drawn in. */
export function officeCards(group: MinistryGroup): AuditAccount[] {
  const drawn = isMinistryGroup(group.slug) ? OFFICE_ORDER[group.slug] : undefined;
  if (!drawn) return worstFirst(group.offices).sort((a, b) => badness(a) - badness(b) || biggest(b) - biggest(a));
  const place = ({ id }: AuditAccount) => drawn.includes(id) ? drawn.indexOf(id) : drawn.length;
  return [...group.offices].sort((a, b) => place(a) - place(b));
}

/** The account in the page's address, or the first card. */
export function chosenAccount(group: MinistryGroup, asked: string | null): AuditAccount | undefined {
  return [...group.offices, ...group.projects, ...group.others].find(({ id }) => id === asked) ?? officeCards(group)[0];
}

/** The office an account belongs to, when the auditor's own name for the account says so. */
export function namedOffice(group: MinistryGroup, account: AuditAccount): AuditAccount | undefined {
  const office = group.offices.find(({ id }) => id === officeOf(account.id));
  return office && namesOffice(account.name, office.name) ? office : undefined;
}

/** At least four rows, and every account that isn't clean. */
export const firstRows = (accounts: readonly AuditAccount[]) =>
  Math.max(FIRST, accounts.filter(({ verdict }) => verdict !== 'clean').length);
