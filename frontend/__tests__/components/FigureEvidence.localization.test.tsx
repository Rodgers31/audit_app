import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import FigureEvidence from '@/components/evidence/FigureEvidence';
import FigureEvidencePage from '@/app/sources/figures/[table]/[id]/FigureEvidencePage';
import { LangProvider, useLang } from '@/lib/i18n/LangProvider';
import fixture from '../fixtures/figure-qualifications.json';
import type { FigureQualification } from '@/lib/evidence/qualification';
import api from '@/lib/api/axios';

jest.mock('@/lib/api/axios', () => ({ __esModule: true, default: { get: jest.fn() } }));

const original = fixture.budget_lines.qualifications.allocated_amount as FigureQualification;
function LanguageControls() {
  const { setLang } = useLang();
  return <>{(['en', 'sw', 'plain'] as const).map(lang => <button key={lang} onClick={() => setLang(lang)}>{lang}</button>)}</>;
}
function renderWithLanguage(children: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(<LangProvider><LanguageControls /><QueryClientProvider client={client}>{children}</QueryClientProvider></LangProvider>);
  return client;
}
beforeEach(() => { localStorage.clear(); jest.clearAllMocks(); });

it.each([
  ['sw', 'Ushahidi wa', 'Takwimu iliyothibitishwa', 'Fungua hati chanzo', 'Maelezo ya ushahidi wa takwimu', 'Baiti za chanzo: zimekaguliwa · Thamani: imelingana'],
  ['plain', 'Evidence for', 'Checked figure', 'Open the source document', 'Details for this figure', 'Source bytes: checked · Value: matched'],
])('switches shared evidence prose to %s without changing source facts or links', (lang, prefix, status, source, details, checks) => {
  renderWithLanguage(<FigureEvidence label='publisher $& label' qualifications={{ allocated_amount: original }} table='budget_lines' recordId={1} />);
  fireEvent.click(screen.getByRole('button', { name: lang }));
  expect(screen.getByRole('button', { name: name => name.endsWith(`${prefix} publisher $& label`) })).toBeInTheDocument();
  expect(screen.getByText(`allocated amount · ${status}`)).toBeInTheDocument();
  expect(screen.getByText(checks)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: source, hidden: true })).toHaveAttribute('href', original.source_url);
  expect(screen.getByRole('link', { name: details, hidden: true })).toHaveAttribute('href', '/sources/figures/budget_lines/1');
  expect(screen.getByText(/Nairobi · FY2024\/25 · KES · actual/)).toBeInTheDocument();
  expect(screen.getByText(/^Central Bank of Kenya ·/)).toBeInTheDocument();
  expect(screen.getByText(/retained source and observation matched/)).toBeInTheDocument();
  expect(screen.getByText(/json path \$\.observation/)).toBeInTheDocument();
  expect(screen.getByText(new RegExp(original.digest!))).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'en' }));
  expect(screen.getByText('allocated amount · Checked figure')).toBeInTheDocument();
});

it.each([
  ['sw', 'Mgao wa bajeti', 'Kipindi cha takwimu', 'Imelinganishwa na ukurasa'],
  ['plain', 'Budget allocation', 'Describes', 'Checked against the page'],
])('switches the exact detail page to %s and preserves zero and selector', async (lang, label, periodLabel, checkedLabel) => {
  (api.get as jest.Mock).mockResolvedValue({ data: { ...fixture.budget_lines, value: '0' } });
  const client = renderWithLanguage(<FigureEvidencePage table='budget_lines' id='1' />);
  await screen.findByRole('heading', { level: 1, name: /^Budget allocation/ });
  fireEvent.click(screen.getByRole('button', { name: lang }));
  expect(screen.getByRole('heading', { level: 1, name: new RegExp(`^${label}`) })).toBeInTheDocument();
  expect(screen.getByTestId('figure-value')).toHaveTextContent(/^0$/);
  expect(document.title).toBe(`${label}: 0 | AuditGava`);
  expect(screen.getByText(periodLabel)).toBeInTheDocument();
  expect(screen.getByText(checkedLabel)).toBeInTheDocument();
  expect(screen.getByText('2024/25')).toBeInTheDocument();
  expect(api.get).toHaveBeenCalledTimes(1);
  expect(api.get).toHaveBeenCalledWith('/provenance/verify/budget_lines', expect.objectContaining({ params: { record_id: '1' } }));
  client.clear();
});

it('switches invalid-reference and absent-evidence fallbacks to Kiswahili', () => {
  renderWithLanguage(<><FigureEvidencePage table='unknown' id='0' /><FigureEvidence label='raw label' /></>);
  fireEvent.click(screen.getByRole('button', { name: 'sw' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Kiungo hiki hakielekezi kwenye takwimu.');
  expect(screen.getByText('Bado hakuna hati chanzo')).toBeInTheDocument();
  expect(screen.getByText(/Hatuna ukaguzi wa takwimu hii/)).toBeInTheDocument();
  expect(api.get).not.toHaveBeenCalled();
});

it('switches request failure and explicit retry to Kiswahili', async () => {
  (api.get as jest.Mock).mockRejectedValue(new Error('fixture offline'));
  const client = renderWithLanguage(<FigureEvidencePage table='budget_lines' id='1' />);
  await screen.findByRole('alert');
  fireEvent.click(screen.getByRole('button', { name: 'sw' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Imeshindikana kupakia ushahidi wa takwimu. Hakuna matokeo ya uthibitisho yanayopatikana.');
  expect(screen.getByRole('button', { name: 'Jaribu tena' })).toBeInTheDocument();
  expect(screen.queryByText(/Checked figure/)).not.toBeInTheDocument();
  client.clear();
});

it.each([
  ['sw', ['Takwimu iliyothibitishwa', 'Chanzo kimetajwa, hakijakaguliwa kikamilifu', 'Ushahidi haupatikani', 'Ushahidi unaokinzana', 'Imekadiriwa kwa modeli', 'Makadirio ya mbele', 'Ushahidi haujakamilika']],
  ['plain', ['Checked figure', 'Source given, not fully checked', 'Evidence is not available', 'Evidence conflicts', 'Modelled', 'Projection', 'Evidence is incomplete']],
])('keeps all evidence statuses distinct after switching to %s', (lang, expected) => {
  const statuses = ['verified', 'qualified', 'unavailable', 'conflicting', 'modelled', 'projected', 'verified'] as const;
  renderWithLanguage(<FigureEvidence label='raw cohort' qualifications={Object.fromEntries(statuses.map((status, index) => [`measure_${index}`, { ...original, status, value_checked: index !== 6 }]))} />);
  fireEvent.click(screen.getByRole('button', { name: lang }));
  expected.forEach((label, index) => expect(screen.getByText(`measure ${index} · ${label}`)).toBeInTheDocument());
  // Plain is the same words as English, so only Kiswahili can show that none were left behind.
  if (lang === 'sw') expect(screen.queryByText(/Checked figure/)).not.toBeInTheDocument();
  expect(screen.queryByText(/Verified total/)).not.toBeInTheDocument();
});

it('localizes loading, missing publication and malformed-record fallbacks without inventing a value', async () => {
  let resolve: (value: unknown) => void = () => {};
  (api.get as jest.Mock).mockImplementation(() => new Promise(done => { resolve = done; }));
  const client = renderWithLanguage(<FigureEvidencePage table='budget_lines' id='1' />);
  fireEvent.click(screen.getByRole('button', { name: 'sw' }));
  expect(screen.getByRole('status')).toHaveTextContent('Inapakia chanzo cha takwimu hii…');
  resolve({ data: { value: null, reason: null, qualifications: { unknown_measure: { status: 'verified', identity: null, reason: null, publisher: null, source_kind: 'unknown', document_bytes_checked: false, value_checked: false } } } });
  await screen.findByText('Haijachapishwa');
  // A row with no answer is left out, not filled with "not recorded".
  expect(screen.queryByText(/hakijarekodiwa|haijarekodiwa/)).not.toBeInTheDocument();
  expect(document.querySelector('dl')).toBeNull();
  expect(screen.getByText('unknown measure · Ushahidi haupatikani')).toBeInTheDocument();
  expect(screen.getByText('Hatuwezi kusema hasa hii ni takwimu gani.')).toBeInTheDocument();
  expect(screen.getByText('Hakuna sababu iliyotolewa.')).toBeInTheDocument();
  expect(screen.getByText('Mchapishaji hapatikani · Chanzo cha aina haijulikani')).toBeInTheDocument();
  expect(screen.getByText('Baiti za chanzo: haijakaguliwa · Thamani: haijakaguliwa')).toBeInTheDocument();
  expect(screen.queryByText(/Checked figure/)).not.toBeInTheDocument();
  client.clear();
});
