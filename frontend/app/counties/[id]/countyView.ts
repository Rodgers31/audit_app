import { AUDIT_YEAR, FIRST_AUDIT_YEAR, countyIdOf } from '@/lib/counties/figures';
import type { FindingLevel } from '@/lib/api/auditRecords';

export const TABS = ['overview', 'money', 'auditor', 'scores'] as const;
export type CountyTab = typeof TABS[number];

/** The page had five tabs. Links that were shared before still open the right one. */
const OLD_TABS: Record<string, CountyTab> = { budget: 'money', audit: 'auditor', accountability: 'scores' };

const first = Number(FIRST_AUDIT_YEAR.slice(0, 4));
/** 2020/21 to 2024/25 */
export const AUDIT_YEARS: readonly string[] = Array.from({ length: Number(AUDIT_YEAR.slice(0, 4)) - first + 1 }, (_, i) =>
  `${first + i}/${String(first + i + 1).slice(2)}`);

export interface CountyView {
  tab: CountyTab;
  /** One audit, or all five */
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

export function viewFrom(asked: Asked, id: string): CountyView {
  const beside = countyIdOf(asked.get('with') ?? '');
  return {
    tab: tabFrom(asked.get('tab')),
    year: among(asked.get('year')?.replace('-', '/') ?? null, ['all', ...AUDIT_YEARS], AUDIT_YEAR),
    level: among(asked.get('level'), ['all', 'serious', 'warning', 'note'], 'all'),
    office: among(asked.get('office'), ['whole', 'executive', 'assembly'], 'whole'),
    finding: asked.get('finding'),
    beside: beside === id ? null : beside,
  };
}

/** The address of a tab, or of a list of findings. What is as it starts is left out. */
export function viewQuery({ tab, year, level, office, finding, beside }: Partial<CountyView>): string {
  const query = new URLSearchParams();
  if (tab && tab !== 'overview') query.set('tab', tab);
  if (year && year !== AUDIT_YEAR) query.set('year', year.replace('/', '-'));
  if (level && level !== 'all') query.set('level', level);
  if (office && office !== 'whole') query.set('office', office);
  if (finding) query.set('finding', finding);
  if (beside) query.set('with', beside);
  const text = query.toString();
  return text ? `?${text}` : '';
}
