import { correctionPrefill, correctionsHref, publicCorrectionPath, readPublicCorrections } from '@/lib/corrections/contracts';
import { validateCorrection } from '@/lib/api/corrections-intake';

describe('corrections prefill', () => {
  it('normalises only supported public URLs and keeps a public county tab', () => {
    expect(correctionPrefill('https://auditgava.org/counties/001/?tab=audit&contact=sample#other', '47'))
      .toEqual({ page: '/counties/001?tab=audit', finding: 47 });
    expect(correctionsHref('/audits?email=sample', 47)).toBe('/corrections?page=%2Faudits&finding=47');
    expect(publicCorrectionPath('/sources/figures/loans/12')).toBe('/sources/figures/loans/12');
    expect(publicCorrectionPath('/counties/001?tab=private')).toBe('/counties/001');
    expect(correctionPrefill('/counties/001?tab=budget', 47).finding).toBeNull();
    expect(publicCorrectionPath('/sources/figures/audits/12')).toBeNull();
    expect(publicCorrectionPath('/counties/001?fy=FY2024/25&tab=audit')).toBe('/counties/001?tab=audit&fy=FY2024%2F25');
  });

  it.each([
    '//other.example/audits', '/\\other.example/audits', 'https://other.example/audits',
    'https://auditgava.com.other.example/audits', 'https://test@auditgava.com/audits',
    'https:///auditgava.com/audits', 'http://auditgava.com/audits', '/admin/corrections',
    '/auth/callback', '/account', '/api/v1/audits', '/audits/something', '/county/../audits',
    '/account/%2e%2e/audits', '/audit%73',
  ])('rejects a non-public target %s', page => {
    expect(correctionPrefill(page, '47')).toEqual({ page: '', finding: null });
  });

  it('keeps only the exact selectors required to open a report view', () => {
    const snapshot = 'a'.repeat(64);
    expect(publicCorrectionPath('/reports/audits/12?view=report&entity=3&snapshot=' + snapshot + '&token=private'))
      .toBe('/reports/audits/12?view=report&snapshot=' + snapshot + '&entity=3');
    expect(publicCorrectionPath('/reports/audits/12?view=report&entity=3')).toBeNull();
  });

  it('drops duplicated and invalid parameters and does not attach a finding to other pages', () => {
    expect(correctionPrefill(['/audits', '/about'], '47')).toEqual({ page: '', finding: null });
    for (const finding of [['47', '48'], '0', '-5', '7.3', '1e8', '9007199254740992']) {
      expect(correctionPrefill('/audits', finding).finding).toBeNull();
    }
    expect(correctionPrefill('/about', '47').finding).toBeNull();
  });
});

describe('private intake and public log', () => {
  const draft = {
    name: 'Synthetic Person', email: 'person@example.invalid', organisation: '',
    page: '/audits', message: 'Synthetic private text', evidence: '', reply: true,
  };
  const reply = {
    id: 'public-reply-1', date: '2026-11-20', status: 'published', path: '/audits',
    kind: 'reply', summary: 'The body provided the source table.',
    namedBody: 'Sample Public Body', findingId: 47,
  };

  it('drops a stale finding when the page changes and validates required fields and evidence', () => {
    expect(validateCorrection(draft, '/audits', 47)).toEqual({
      errors: {},
      submission: {
        kind: 'reply', name: draft.name, email: draft.email, page: '/audits', message: draft.message,
        findingId: 47, organisation: null, evidence: null,
      },
    });
    expect(validateCorrection({ ...draft, page: '/about' }, '/audits', 47).submission.findingId).toBeNull();
    expect(validateCorrection({ ...draft, name: ' ', email: 'bad', evidence: 'javascript:alert(1)' }, '/audits', 47).errors)
      .toEqual({ name: true, email: true, evidence: true });
  });

  it('projects only published fields with valid dates and matching case context', () => {
    const { status: _status, ...publicReply } = reply;
    expect(readPublicCorrections([{ ...draft, ...reply, operatorNote: 'private' }])).toEqual([publicReply]);
    expect(readPublicCorrections([{ ...reply, status: 'accepted' }])).toBeNull();
    expect(readPublicCorrections([{ ...reply, date: '2026-02-30' }])).toBeNull();
    expect(readPublicCorrections([{ ...reply, path: '/audits?token=private' }])).toBeNull();
    expect(readPublicCorrections([{ ...reply, findingId: null }])).toBeNull();
    expect(readPublicCorrections([reply, reply])).toBeNull();
  });
});
