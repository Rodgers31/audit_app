import { countyIdOf } from '@/lib/counties/figures';
import type { FindingLevel } from '@/lib/api/auditRecords';
import { auditYears } from '@/lib/years';

export const TABS = ['overview', 'money', 'auditor', 'scores'] as const;
export type CountyTab = typeof TABS[number];

/** The page had five tabs. Links that were shared before still open the right one. */
const OLD_TABS: Record<string, CountyTab> = { budget: 'money', audit: 'auditor', accountability: 'scores' };

export interface CountyView {
  tab: CountyTab;
  /** One audit, or all of them */
  year: string;
  level: FindingLevel | 'all';
  office: 'whole' | 'executive' | 'assembly';
  /** The open finding's key */
  finding: string | null;
  /** The county this one was being compared with */
  beside: string | null;
}

type Asked = { get(name: string): string | null };
const among = <T extends string>(value: string | null, allowed: readonly T[], otherwise: T) =>
  allowed.includes(value as T) ? value as T : otherwise;

export function tabFrom(value: string | null | undefined): CountyTab {
  if (value && Object.hasOwn(OLD_TABS, value)) return OLD_TABS[value];
  return among(value ?? null, TABS, 'overview');
}

export function viewFrom(asked: Asked, id: string, newest: string): CountyView {
  const beside = countyIdOf(asked.get('with') ?? '');
  return {
    tab: tabFrom(asked.get('tab')),
    year: among(asked.get('year')?.replace('-', '/') ?? null, ['all', ...auditYears(newest)], newest),
    level: among(asked.get('level'), ['all', 'serious', 'warning', 'note'], 'all'),
    office: among(asked.get('office'), ['whole', 'executive', 'assembly'], 'whole'),
    finding: asked.get('finding'),
    beside: beside === id ? null : beside,
  };
}

/** The address of a tab, or of a list of findings. What is as it starts is left out, so a year needs the newest beside it. */
export function viewQuery({ tab, year, level, office, finding, beside }: Partial<CountyView>, newest?: string): string {
  const query = new URLSearchParams();
  if (tab && tab !== 'overview') query.set('tab', tab);
  // A link to one finding always says its year, or it would stop working once there is a newer audit.
  if (year && (finding || year !== newest)) query.set('year', year.replace('/', '-'));
  if (level && level !== 'all') query.set('level', level);
  if (office && office !== 'whole') query.set('office', office);
  if (finding) query.set('finding', finding);
  if (beside) query.set('with', beside);
  const text = query.toString();
  return text ? `?${text}` : '';
}
