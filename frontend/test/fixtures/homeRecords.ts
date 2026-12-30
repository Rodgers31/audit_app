/** Real answers of the routes Home reads, cut down to six counties. No test number is made up here. */
import answers from './homeRecords.json';

const { findings, ...routes } = answers;

/** What a route sends for this address. Throws for one Home should not ask for. */
export function homeRecords(url: string, params: Record<string, unknown> = {}): unknown {
  const asked = new URL(url, 'http://test');
  const path = asked.pathname.replace(/^\/api\/v1/, '');
  const given = (name: string) => params[name] ?? asked.searchParams.get(name);
  if (path === '/audit-records/findings') {
    return given('scope') === 'national' ? findings.national : given('county') === 'tana-river' ? findings['tana-river'] : findings.nairobi;
  }
  if (!(path in routes)) throw new Error(`Home asked for ${path}`);
  return JSON.parse(JSON.stringify(routes[path as keyof typeof routes]));
}
