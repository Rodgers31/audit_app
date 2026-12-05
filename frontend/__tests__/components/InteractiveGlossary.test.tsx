/**
 * Tests for InteractiveGlossary — the live-figure path (audit §2.7).
 *
 * The glossary's fiscal example magnitudes (GDP, budget, debt, equitable
 * share) are no longer hardcoded literals; they are fetched from
 * /learn/civic-figures and interpolated into each term's template. When the
 * API is unavailable, each term can show an appropriate fallback.
 *
 * Covers:
 *  - live figures resolve into the example text (trillion + billion paths)
 *  - the period (data year / fiscal year) is substituted in
 *  - a failed fetch degrades to the dated fallback, never a blank/zero
 */

import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LangProvider } from '@/lib/i18n/LangProvider';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ back: jest.fn() }),
}));

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ children, href }: any) => <a href={href}>{children}</a>,
}));

jest.mock('@/lib/api/civic', () => ({ ...jest.requireActual('@/lib/api/civic'), getCivicFigures: jest.fn() }));
import { getCivicFigures } from '@/lib/api/civic';
const mockGetCivicFigures = getCivicFigures as jest.MockedFunction<
  typeof getCivicFigures
>;

import InteractiveGlossary from '@/components/InteractiveGlossary';

function renderGlossary(lang: 'en' | 'plain' | 'sw' = 'en') {
  window.localStorage.setItem('auditgava-lang', lang);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <LangProvider><InteractiveGlossary /></LangProvider>
    </QueryClientProvider>
  );
}

const FIGURES = {
  status: 'success',
  data_source: 'database',
  figures: {
    nominal_gdp: {
      available: true,
      value: 16_224_478_000_000,
      unit: 'kes',
      period: '2024',
      source: 'World Bank / KNBS',
      as_of: '2024-12-31',
      data_quality: 'official',
    },
    equitable_share: {
      available: true,
      value: 420_000_000_000,
      unit: 'kes',
      period: 'FY 2026/27',
      source: 'National Treasury fiscal framework',
      as_of: null,
      data_quality: 'official',
      citation: {
        column: 'Approved', url: 'https://www.treasury.go.ke/budget-summary.pdf',
        publisher: 'The National Treasury', title: 'Budget Summary', page: 'Annex Table 2a, PDF p.63',
      },
    },
  },
};

afterEach(() => {
  jest.clearAllMocks();
  window.localStorage.removeItem('auditgava-lang');
  window.history.replaceState(null, '', '/');
});

it('interpolates live GDP (trillion) and equitable share (billion) figures', async () => {
  mockGetCivicFigures.mockResolvedValue(FIGURES as any);
  renderGlossary();

  // Expand the GDP term, then assert the LIVE value + period appear.
  fireEvent.click(screen.getByText('Gross Domestic Product'));
  expect(
    await screen.findByText(
      /Kenya's nominal GDP was about KES 16\.22 trillion in 2024/
    )
  ).toBeInTheDocument();

  // Expand the Equitable Share term, assert the billion-path + fiscal year.
  fireEvent.click(screen.getByText('Equitable Share'));
  expect(
    await screen.findByText(
      'The approved column in Treasury’s Budget Summary shows an equitable share of about KES 420 billion for FY 2026/27.'
    )
  ).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Open source' })).toHaveAttribute(
    'href', 'https://www.treasury.go.ke/budget-summary.pdf#page=63',
  );
});

it('falls back to the dated example when the API fails', async () => {
  mockGetCivicFigures.mockRejectedValue(new Error('network down'));
  renderGlossary();

  fireEvent.click(screen.getByText('Gross Domestic Product'));

  // Dated last-known-good fallback — never a blank or fabricated current value.
  await waitFor(() =>
    expect(
      screen.getByText(
        /Kenya's nominal GDP was approximately KES 15\.0 trillion in 2023/
      )
    ).toBeInTheDocument()
  );
});


it('indexes the glossary and data-page terms, keeps search aliases and disables empty letters', () => {
  mockGetCivicFigures.mockResolvedValue({ status: 'success', data_source: 'empty', figures: {} });
  renderGlossary();
  expect(screen.getByText('30 terms across 6 themes')).toBeInTheDocument();
  const search = screen.getByRole('searchbox', { name: 'Search glossary' });
  expect(search).toHaveAttribute('placeholder', 'Search 30 terms');
  expect(screen.getByRole('button', { name: 'Z' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'A' }));
  expect(screen.getByRole('button', { name: 'Absorption rate' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Pending bills' })).not.toBeInTheDocument();

  fireEvent.change(search, { target: { value: 'buDget-execution-rate' } });
  expect(screen.getByRole('button', { name: 'Absorption rate' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'P' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Reset filters' }));
  expect(search).toHaveFocus();
  expect(screen.getByRole('button', { name: 'Pending bills' })).toBeInTheDocument();
});

it('keeps the projected basis and only links a supplied live-example receipt', async () => {
  mockGetCivicFigures.mockResolvedValue({
    ...FIGURES,
    figures: { ...FIGURES.figures, nominal_gdp: {
      ...FIGURES.figures.nominal_gdp, data_quality: 'projected',
      citation: { url: 'https://www.treasury.go.ke/source.pdf' },
    } },
  } as Awaited<ReturnType<typeof getCivicFigures>>);
  renderGlossary();
  fireEvent.click(screen.getByText('Gross Domestic Product'));
  expect(await screen.findByText('2024 projection: about KES 16.22 trillion.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Open source' })).toHaveAttribute('href', 'https://www.treasury.go.ke/source.pdf');
  expect(screen.queryByText(/Kenya's nominal GDP was about/)).not.toBeInTheDocument();
});

it('preserves an older approved Treasury observation with a bare fiscal year and no publisher field', async () => {
  mockGetCivicFigures.mockResolvedValue({
    ...FIGURES,
    figures: { ...FIGURES.figures, equitable_share: {
      ...FIGURES.figures.equitable_share,
      period: '2025/26',
      value: 405_000_000_000,
      citation: {
        column: 'Approved', url: 'https://www.treasury.go.ke/synthetic-test-fixture.pdf',
        page: 'Annex Table 2a, PDF p.63', title: 'SYNTHETIC TEST EVIDENCE',
      },
    } },
  });
  renderGlossary();
  fireEvent.click(screen.getByText('Equitable Share'));
  expect(await screen.findByText('The approved column in Treasury’s Budget Summary shows an equitable share of about KES 405 billion for 2025/26.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Open source' })).toHaveAttribute('href', 'https://www.treasury.go.ke/synthetic-test-fixture.pdf#page=63');
});

it('shows the citation when the framework column is unconfirmed', async () => {
  mockGetCivicFigures.mockResolvedValue({
    ...FIGURES,
    figures: { ...FIGURES.figures, equitable_share: {
      ...FIGURES.figures.equitable_share,
      citation: { ...FIGURES.figures.equitable_share.citation, column: undefined },
    } },
  });
  renderGlossary();
  fireEvent.click(screen.getByText('Equitable Share'));
  expect(await screen.findByText('Treasury’s fiscal framework shows an equitable share of about KES 420 billion for FY 2026/27 (Basis unconfirmed).')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Open source' })).toHaveAttribute('href', 'https://www.treasury.go.ke/budget-summary.pdf#page=63');
});

it('keeps the source and labels an earlier supplementary observation', async () => {
  mockGetCivicFigures.mockResolvedValue({
    ...FIGURES,
    figures: { ...FIGURES.figures, equitable_share: {
      ...FIGURES.figures.equitable_share,
      period: 'FY 2024/25',
      value: 418_300_000_000,
      citation: { ...FIGURES.figures.equitable_share.citation, column: 'Supplementary I', page: 'PDF p. 62' },
    } },
  });
  renderGlossary();
  fireEvent.click(screen.getByText('Equitable Share'));
  expect(await screen.findByText('Treasury’s fiscal framework shows an equitable share of about KES 418.3 billion for FY 2024/25 (Supplementary I).')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Open source' })).toHaveAttribute('href', 'https://www.treasury.go.ke/budget-summary.pdf#page=62');
});

it.each([
  ['sw', 'Fungua chanzo', 'KES bilioni 420'],
  ['plain', 'Open source', 'KES 420 billion'],
] as const)('localizes the Treasury reading and keeps its source link in %s', async (lang, linkName, amount) => {
  mockGetCivicFigures.mockResolvedValue(FIGURES);
  renderGlossary(lang);
  fireEvent.click(screen.getByText('Equitable Share'));
  expect(await screen.findByText(new RegExp(amount, 'i'))).toBeInTheDocument();
  expect(screen.getByRole('link', { name: linkName })).toHaveAttribute('href', 'https://www.treasury.go.ke/budget-summary.pdf#page=63');
});

it.each([
  ['a draft bill', { source: 'Division of Revenue Bill' }],
  ['an enactment in the Treasury slot', { source: 'Kenya Law', value: 428_000_000_000 }],
  ['a reported receipt', { source: 'Controller of Budget' }],
  ['a conflicting citation publisher', {
    citation: { ...FIGURES.figures.equitable_share.citation, publisher: 'Controller of Budget' },
  }],
  ['an inferred publisher on a non-Treasury host', {
    citation: { ...FIGURES.figures.equitable_share.citation, publisher: undefined, url: 'https://www.cob.go.ke/budget-summary.pdf' },
  }],
  ['an explicit Treasury publisher with a conflicting CoB URL', {
    citation: { ...FIGURES.figures.equitable_share.citation, url: 'https://cob.go.ke/budget-summary.pdf' },
  }],
  ['a projected framework column', {
    citation: { ...FIGURES.figures.equitable_share.citation, column: 'Projected' },
  }],
  ['a missing edition citation', { citation: undefined }],
  ['a missing fiscal year', { period: null }],
  ['a nonconsecutive fiscal year', { period: 'FY 2025/27' }],
])('withholds the glossary amount with %s', async (_scenario, override) => {
  mockGetCivicFigures.mockResolvedValue({
    ...FIGURES,
    figures: { ...FIGURES.figures, equitable_share: { ...FIGURES.figures.equitable_share, ...override } },
  });
  renderGlossary();
  fireEvent.click(screen.getByText('Gross Domestic Product'));
  await screen.findByText(/Kenya's nominal GDP was about KES 16\.22 trillion/);
  fireEvent.click(screen.getByText('Equitable Share'));
  expect(screen.getByText('The Treasury fiscal framework figure is unavailable.')).toBeInTheDocument();
  expect(screen.queryByText(/KES (400B|420 billion|428 billion)/)).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Open source' })).not.toBeInTheDocument();
});

it('keeps constitutional context separate from the definition source', () => {
  mockGetCivicFigures.mockResolvedValue({ status: 'success', data_source: 'empty', figures: {} });
  renderGlossary();
  expect(screen.getByRole('link', { name: /Constitutional context.*Article 229/ })).toHaveAttribute('href', '/learn?article=229');
  fireEvent.click(screen.getByRole('button', { name: 'Qualified opinion' }));
  expect(screen.getByRole('heading', { name: 'Definition source' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Office of the Auditor-General/ })).toHaveAttribute('href', expect.stringContaining('libraryir.parliament.go.ke'));
  const qualified = screen.getByRole('button', { name: 'Qualified opinion' }).closest('li');
  expect(qualified?.querySelector('a[href="/audits"]')).toHaveTextContent('Audit findings');
});

it('explains who receives and acts on government audit reports', () => {
  mockGetCivicFigures.mockResolvedValue({ status: 'success', data_source: 'empty', figures: {} });
  renderGlossary();

  expect(screen.getByText(/public money was used lawfully and effectively/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Government Audit' }));
  expect(screen.getByText(/sends reports to Parliament or the relevant county assembly/)).toBeInTheDocument();
  expect(screen.getByText(/county assembly receives an audit report.*within three months/)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /^Article 229.*Auditor-General/ })).toHaveAttribute('href', '/learn?article=229');
});

it('explains the exceptions and lawful withdrawals from the Consolidated Fund', () => {
  mockGetCivicFigures.mockResolvedValue({ status: 'success', data_source: 'empty', figures: {} });
  renderGlossary();

  expect(screen.getByText(/main fund for national government receipts, subject to exceptions set by law/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Consolidated Fund' }));
  expect(screen.getByText(/public fund created for a specific purpose.*keep it to cover its own expenses/)).toBeInTheDocument();
  expect(screen.getByText(/Appropriation Act can authorise a withdrawal/)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Article 206.*Consolidated Fund/ })).toHaveAttribute('href', '/learn?article=206');
});
