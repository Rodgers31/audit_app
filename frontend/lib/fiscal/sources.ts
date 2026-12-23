/** Which report a figure comes from, in the short names the Budget and Debt pages use, with a way to each page. */
import type { SourceProps } from '@/components/kit';
import type { Lang } from '@/lib/i18n/messages';

/** What the fiscal, debt and Controller of Budget routes all send. */
export interface ReportSource {
  publisher: string;
  title: string;
  page: number | null;
  link: string;
  url?: string;
  kept_because?: string | null;
  last_read_on?: string;
}

/** Reports with a short name of their own, from the title the route sends. The newest edition needs no year. */
const NAMES: readonly [RegExp, en: string, sw: string][] = [
  [/^Budget Review and Outlook Paper 2026/, 'Treasury budget review', 'Mapitio ya bajeti ya Hazina'],
  [/^Budget Review and Outlook Paper (\d{4})/, 'Treasury budget review $1', 'Mapitio ya bajeti ya Hazina $1'],
  [/^Budget Summary/, 'Treasury budget summary', 'Muhtasari wa bajeti wa Hazina'],
  [/^Programme Based Budget/, 'Treasury budget book', 'Kitabu cha bajeti cha Hazina'],
  [/^Annual Public Debt Report 2025\/26/, 'Treasury debt report', 'Ripoti ya deni ya Hazina'],
  [/^Annual Public Debt Report (\S+)/, 'Treasury debt report $1', 'Ripoti ya deni ya Hazina $1'],
  [/^Quarterly Economic and Budgetary Review/, 'Treasury quarterly review', 'Mapitio ya robo mwaka ya Hazina'],
  [/^Budget Policy Statement (\d{4})/, 'Treasury budget policy $1', 'Sera ya bajeti ya Hazina $1'],
  [/^Statistical Bulletin, (\w+ \d{4})/, 'Central Bank of Kenya, $1', 'Benki Kuu ya Kenya, $1'],
  [/^2019 Kenya Population and Housing Census/, 'Bureau of Statistics', 'Shirika la Takwimu'],
];
const PUBLISHERS_SW: Record<string, string> = {
  'The National Treasury': 'Hazina ya Taifa',
  'Controller of Budget': 'Msimamizi wa Bajeti',
  'Central Bank of Kenya': 'Benki Kuu ya Kenya',
  'Kenya National Bureau of Statistics': 'Shirika la Taifa la Takwimu',
  'IMF and World Bank': 'IMF na Benki ya Dunia',
  'World Bank': 'Benki ya Dunia',
};

export function sourceName({ publisher, title }: Pick<ReportSource, 'publisher' | 'title'>, lang: Lang) {
  const sw = lang === 'sw';
  for (const [pattern, en, swahili] of NAMES) {
    const found = pattern.exec(title);
    if (found) return (sw ? swahili : en).replace('$1', found[1] ?? '');
  }
  return (sw && PUBLISHERS_SW[publisher]) || publisher;
}

export interface SourceGroup {
  name: string;
  detail?: string;
  /** Each page once, in order. Empty for a web table, which has no pages. */
  pages: { page: number; href: string }[];
  /** Opens a source with no page */
  href: string;
}

/** One line for each report, holding every page of it that was used. */
export function groupSources(sources: readonly (ReportSource | null | undefined)[], lang: Lang, detail?: string): SourceGroup[] {
  const groups = new Map<string, SourceGroup>();
  for (const source of sources) {
    if (!source) continue;
    const name = sourceName(source, lang);
    // Two reports can share a name. Page 56 of one is not page 56 of the other.
    const key = `${name} ${source.link.replace(/#.*$/, '')}`;
    const group = groups.get(key) ?? { name, detail, pages: [], href: source.link };
    groups.set(key, group);
    if (source.page !== null && !group.pages.some(({ page }) => page === source.page)) {
      group.pages.push({ page: source.page, href: source.link });
      group.pages.sort((a, b) => a.page - b.page);
    }
  }
  return Array.from(groups.values());
}

/** For a part that takes one source, such as `DidNotLoad`. */
export function oneSource(source: ReportSource, lang: Lang, detail?: string): SourceProps {
  return { publisher: sourceName(source, lang), page: source.page, detail, href: source.link };
}
