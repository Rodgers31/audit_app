import { COUNTY_LINKS } from '@/lib/counties/lookup';

/** The 47 counties by the id every audit answer uses, such as `tana-river`. */
export const COUNTIES = COUNTY_LINKS.map(({ name, slug }) => ({
  id: name.toLowerCase().replace(/'/g, '').replace(/\s+/g, '-'), name: name.replace("'", '’'),
  /** The county page, on what the auditor found */
  href: `/counties/${slug}?tab=auditor`,
})).sort((a, b) => a.name.localeCompare(b.name, 'en-KE'));

export const county = (id: string | null | undefined) => COUNTIES.find(item => item.id === id);
