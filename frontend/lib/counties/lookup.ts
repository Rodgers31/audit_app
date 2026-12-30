import { normalizeCountyName, REGION_COUNTIES } from './regions';

export const COUNTY_LINKS = Object.values(REGION_COUNTIES).flat().map(name => ({
  name,
  // The county API accepts the official name with its apostrophe preserved.
  slug: name === "Murang'a" ? 'Murang%27a' : name.toLowerCase().replace(/'/g, '').replace(/\s+/g, '-'),
}));

const searchableCounties = COUNTY_LINKS.map(({ name, slug }) => ({
  name,
  href: `/counties/${slug}`,
  key: normalizeCountyName(name),
})).sort((a, b) => a.name.localeCompare(b.name, 'en-KE'));

export function findCountyLinks(query: string) {
  const term = normalizeCountyName(query);
  if (!term) return [];
  return searchableCounties.filter(({ key }) => key.includes(term)).sort(
    (a, b) => Number(b.key === term) - Number(a.key === term) ||
      Number(b.key.startsWith(term)) - Number(a.key.startsWith(term))
  );
}

function nameDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let index = 0; index < a.length; index += 1) {
    const next = [index + 1];
    for (let offset = 0; offset < b.length; offset += 1) {
      next.push(Math.min(
        next[offset] + 1,
        previous[offset + 1] + 1,
        previous[offset] + Number(a[index] !== b[offset]),
      ));
    }
    previous = next;
  }
  return previous[b.length];
}

export function suggestCountyLink(id: string) {
  let route: string;
  try {
    route = decodeURIComponent(id).trim().toLowerCase();
  } catch {
    return undefined;
  }
  const term = normalizeCountyName(route.replace(/-county$/, ''));
  if (!/^[a-z]{4,40}$/.test(term)) return undefined;
  const [closest, runnerUp] = searchableCounties.map(county => ({
    county, distance: nameDistance(term, county.key),
  })).sort((a, b) => a.distance - b.distance);
  const limit = Math.min(3, Math.floor(term.length / 4));
  if (!closest || closest.distance > limit || closest.distance === runnerUp?.distance) return undefined;
  if (decodeURIComponent(closest.county.href).toLowerCase() === `/counties/${route}`) return undefined;
  return closest.county;
}
