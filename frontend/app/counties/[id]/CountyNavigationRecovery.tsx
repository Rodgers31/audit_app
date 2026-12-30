'use client';

import PageRecovery from '@/components/layout/PageRecovery';

export function isInterruptedCountyNavigation(
  pathname: string | null,
  countyId: string | string[] | undefined,
  error: { message: string; digest?: string },
): boolean {
  if (error.digest || error.message !== 'Connection closed.') return false;
  // Next provides the dynamic county parameter for codes, database slugs and
  // other aliases. Static sibling routes such as /counties/compare lack it.
  return typeof countyId === 'string' && countyId.length > 0 && /^\/counties\/[^/]+\/?$/.test(pathname ?? '');
}

export default function CountyNavigationRecovery() {
  return <PageRecovery title='county.page.title_fallback' message='county.page.failed_load'
    href='/counties' link='county.page.all_counties_short' />;
}
