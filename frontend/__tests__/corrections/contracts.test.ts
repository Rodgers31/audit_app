import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { correctionPrefill, correctionsHref, publicCorrectionPath, readPublicCorrections } from '@/lib/corrections/contracts';
import { validateCorrection } from '@/lib/api/corrections-intake';

/** The server reads the same list, so the form never writes an address the server refuses. */
const PAGES: { kept: Record<string, string>; refused: string[] } = JSON.parse(readFileSync(join(process.cwd(), '../backend/tests/fixtures/correction_pages.json'), 'utf8'));

describe('the page a report is about', () => {
  test.each(Object.entries(PAGES.kept))('%s is written as %s', (given, written) => {
    expect(publicCorrectionPath(given)).toBe(written);
    expect(publicCorrectionPath(written)).toBe(written);
  });
  test.each([...PAGES.refused, 'javascript:alert(1)', 'debt'])('%s is not one of ours', given => {
    expect(correctionPrefill(given)).toBe('');
    expect(correctionsHref(given)).toBe('/corrections');
  });
  test('an address given twice is dropped', () => expect(correctionPrefill(['/audits', '/about'])).toBe(''));

  test('a report view keeps only what opens it', () => {
    const snapshot = 'a'.repeat(64);
    expect(publicCorrectionPath(`/reports/audits/12?view=report&entity=3&snapshot=${snapshot}&token=private`))
      .toBe(`/reports/audits/12?view=report&snapshot=${snapshot}&entity=3`);
    expect(publicCorrectionPath('/reports/audits/12?view=report&entity=3')).toBeNull();
  });
});

describe('what goes to us', () => {
  const draft = { page: '/debt', message: ' The year is wrong. ', evidence: '', organisation: 'Typed, then closed', email: 'typed@example.invalid', reply: false, answer: false };

  test('no email without asking for an answer, and no office without a reply', () => {
    expect(validateCorrection(draft)).toEqual({ errors: {}, submission: {
      page: '/debt', message: 'The year is wrong.', evidence: null, kind: 'error', organisation: null, email: null } });
    expect(validateCorrection({ ...draft, answer: true, reply: true }).submission).toMatchObject({
      kind: 'reply', organisation: 'Typed, then closed', email: 'typed@example.invalid' });
  });
  test('what is still missing', () => {
    expect(validateCorrection({ page: '/gone', message: ' ', evidence: 'javascript:alert(1)', organisation: ' ', email: 'bad', reply: true, answer: true }).errors)
      .toEqual({ page: true, message: true, evidence: true, organisation: true, email: true });
  });
});

describe('the public record', () => {
  const reply = { id: 'one', date: '2026-11-20', status: 'published', path: '/audits', kind: 'reply', summary: 'The office sent the table.', namedBody: 'Sample office' };
  test('shows only what was published, and refuses anything else', () => {
    const { status: _, ...shown } = reply;
    expect(readPublicCorrections([{ ...reply, message: 'private', email: 'private@example.invalid' }])).toEqual([shown]);
    for (const wrong of [{ status: 'new' }, { date: '2026-02-30' }, { path: '/audits?token=private' }, { namedBody: null }, { summary: '' }, { kind: 'other' }]) {
      expect(readPublicCorrections([{ ...reply, ...wrong }])).toBeNull();
    }
    expect(readPublicCorrections([reply, reply])).toBeNull();
  });
});
