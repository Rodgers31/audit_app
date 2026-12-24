import type { BudgetSource } from '@/lib/api/budgetRecords';

/** The pages some figures are printed on, in order, and a link that opens the first. */
export function pagesOf(sources: readonly (BudgetSource | null | undefined)[]) {
  const known = sources.filter((source): source is BudgetSource => !!source);
  const pages = Array.from(new Set(known.flatMap(source => source.page ?? []))).sort((a, b) => a - b);
  return { pages, link: known.find(source => source.page === pages[0])?.link ?? null };
}
