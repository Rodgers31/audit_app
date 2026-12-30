import { readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import routes from '../e2e/route-coverage.json';

test('every application page has one browser coverage entry', () => {
  const app = join(process.cwd(), 'app');
  const pages = readdirSync(app, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name === 'page.tsx')
    .map(entry => '/' + relative(app, entry.parentPath).split(sep)
      .filter(segment => !segment.startsWith('(') && !segment.startsWith('@'))
      .join('/'))
    .sort();
  expect(routes.map(({ route }) => route).sort()).toEqual(pages);
  for (const { route, access, sample, heading, coverage } of routes) {
    expect(['public', 'account', 'admin', 'gated']).toContain(access);
    const path = new URL(sample, 'https://www.auditgava.com');
    const pattern = route.split('/').map(segment => segment.startsWith('[') ? '[^/]+' : segment).join('/');
    expect(path.origin).toBe('https://www.auditgava.com');
    expect(path.pathname).toMatch(new RegExp(`^${pattern}$`));
    expect(coverage.trim()).toBeTruthy();
    if (access === 'public') expect(heading?.trim()).toBeTruthy();
  }
});
