import { isInterruptedCountyNavigation } from '@/app/counties/[id]/CountyNavigationRecovery';

const interrupted = new Error('Connection closed.');

describe('County Flight recovery', () => {
  it.each(['001', '47', 'code%3A001', 'Murang%27a', 'muranga-county'])(
    'offers recovery for a county parameter %s',
    id => expect(isInterruptedCountyNavigation('/counties/' + id, id, interrupted)).toBe(true),
  );

  it.each([null, '/', '/budget', '/counties', '/counties/001/other', '/reports/budget/001'])(
    'leaves the global fallback for path %s',
    pathname => expect(isInterruptedCountyNavigation(pathname, '001', interrupted)).toBe(false),
  );

  it('leaves the global fallback for a static county sibling', () => {
    expect(isInterruptedCountyNavigation('/counties/compare', undefined, interrupted)).toBe(false);
  });

  it('leaves other client and server errors with the global fallback', () => {
    const serverError = { message: interrupted.message, digest: 'server-error' };
    expect(isInterruptedCountyNavigation('/counties/001', '001', new Error('Something else failed.'))).toBe(false);
    expect(isInterruptedCountyNavigation('/counties/001', '001', serverError)).toBe(false);
  });
});
