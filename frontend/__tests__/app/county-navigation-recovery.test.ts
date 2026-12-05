import { isInterruptedCountyNavigation } from '@/app/counties/[id]/CountyNavigationRecovery';

const interrupted = new Error('Connection closed.');

describe('County Flight recovery', () => {
  it.each(['/counties/001', '/counties/47', '/counties/code%3A001', '/counties/Murang%27a'])(
    'offers recovery for county route %s',
    pathname => expect(isInterruptedCountyNavigation(pathname, interrupted)).toBe(true),
  );

  it.each([null, '/', '/budget', '/counties', '/counties/compare', '/counties/unknown', '/counties/001/other'])(
    'leaves the global fallback for path %s',
    pathname => expect(isInterruptedCountyNavigation(pathname, interrupted)).toBe(false),
  );

  it('leaves other client and server errors with the global fallback', () => {
    const serverError = { message: interrupted.message, digest: 'server-error' };
    expect(isInterruptedCountyNavigation('/counties/001', new Error('Something else failed.'))).toBe(false);
    expect(isInterruptedCountyNavigation('/counties/001', serverError)).toBe(false);
  });
});
