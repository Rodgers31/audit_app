import React from 'react';
import { JUNE_2026_DEBT_HEADLINE } from '../../test/fixtures/debtHeadline';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { LangProvider, useLang } from '@/lib/i18n/LangProvider';
import FigureEvidence from '@/components/evidence/FigureEvidence';
import OverviewTab from '@/app/counties/[id]/tabs/OverviewTab';
import EconomicContextStrip from '@/components/budget/EconomicContextStrip';
import { nominalGdpReceipt } from '../../test/fixtures/budgetEconomicContext';
import ExecutionAuditLens from '@/components/budget/ExecutionAuditLens';
import { SummaryStrip } from '@/components/dashboard/HeroSection';
import profile from '../fixtures/figure-profile.json';
import fixture from '../fixtures/figure-qualifications.json';
import type { CountyComprehensive } from '@/types';

jest.mock('framer-motion', () => ({ motion: new Proxy({}, { get: () => ({ children, initial: _i, animate: _a, whileInView: _w, viewport: _v, transition: _t, ...props }: any) => <div {...props}>{children}</div> }) }));
jest.mock('@/components/dashboard/DebtExplainerModal', () => ({ __esModule: true, default: () => null }));
jest.mock('@/lib/react-query/useDebt', () => ({
  useDebtHeadline: () => ({ data: {
    ...JUNE_2026_DEBT_HEADLINE, observation: { ...JUNE_2026_DEBT_HEADLINE.observation, total_debt_kes: 0 },
  } }),
  useDebtTimeline: () => ({ data: undefined }),
  useNationalDebtOverview: () => ({ data: { status: 'success', data: { total_outstanding: 0, gdp: 0, debt_to_gdp_ratio: 0,
    reconciliation: { primary_source: 'loans_table', primary_value_kes: 0 },
    debt_to_gdp_year: 2025, debt_to_gdp_source: 'IMF World Economic Outlook',
    debt_to_gdp_basis: 'IMF General Government Gross Debt, % of GDP (GGXWDG_NGDP)',
    categories: {}, figure_qualifications: { loans: {}, gdp_data: {}, derived_ratio: { status: 'qualified', reason: 'published_imf_ratio_outside_seven_table_contract' } } } } }),
}));
jest.mock('@/lib/react-query/useFiscal', () => ({ useFiscalSummary: () => ({ data: undefined }) }));
function Controls() { const { setLang } = useLang(); return <>{(['en', 'sw', 'plain'] as const).map(lang => <button key={lang} onClick={() => setLang(lang)}>{lang}</button>)}</>; }
function subject(children: React.ReactNode) { render(<LangProvider><Controls />{children}</LangProvider>); }
beforeEach(() => localStorage.clear());
function evidence(label: string) {
  const el = document.querySelector(`[data-figure-evidence="${label}"]`);
  if (!(el instanceof HTMLElement)) throw new Error(`Missing original selector: ${label}`);
  return within(el);
}

it.each([
  ['sw', 'Pato la kaunti', 'Kiwango cha umaskini: 0%', 'Umaskini uliokithiri: Haijachapishwa', 'Ushahidi wa pato la kaunti', 'Ushahidi wa takwimu za bajeti ya kaunti'],
  ['plain', 'County economic output', 'People below the poverty line: 0%', 'Extreme poverty: Not published', 'Evidence for county economic output', 'Evidence for county budget observations'],
])('localizes real county economic facts and budget disclosure in %s without changing selectors or zero', (lang, title, zero, absent, gcp, budget) => {
  subject(<OverviewTab data={profile as unknown as CountyComprehensive} />);
  fireEvent.click(screen.getByRole('button', { name: lang }));
  expect(screen.getByRole('heading', { name: `${title} · 2024` })).toBeInTheDocument();
  expect(screen.getByText(zero)).toBeInTheDocument();
  expect(screen.getByText(absent)).toBeInTheDocument();
  expect(evidence('gross county product').getByRole('button', { name: new RegExp(gcp) })).toBeInTheDocument();
  expect(evidence('county budget observations').getByRole('button', { name: new RegExp(budget) })).toBeInTheDocument();
  expect(evidence('gross county product').getByRole('link', { hidden: true, name: lang === 'sw' ? 'Maelezo ya ushahidi wa takwimu' : 'Details for this observation' })).toHaveAttribute('href', `/sources/figures/gdp_data/${profile.economic_profile.latest_gcp.record_id}`);
  expect(within(screen.getByRole('heading', { name: `${title} · 2024` }).parentElement!).getByText('KES 0')).toBeInTheDocument();
});

it.each([
  ['sw', 'Ushahidi wa mgao na matumizi ya Health $&'],
  ['plain', 'Evidence for Health $& allocation and spending'],
])('localizes actual sector disclosure application copy in %s and keeps the raw sector label', (lang, expected) => {
  subject(<ExecutionAuditLens fiscalYear='FY2024/25' rows={[{ sector: 'Health $&', allocated: 100, spent: 0, unspent: 100, execution_rate: 0, qualifications: fixture.budget_lines.qualifications as any }]} />);
  fireEvent.click(screen.getByRole('button', { name: lang }));
  expect(evidence('Health $& allocation and expenditure').getByRole('button', { name: name => name.endsWith(expected) })).toBeInTheDocument();
  expect(screen.getByText('Health $&', { exact: true })).toBeVisible();
});

it.each([
  ['sw', 'Ushahidi wa mfumuko wa bei', 'Ushahidi wa bajeti / GDP'],
  ['plain', 'Evidence for price increases', 'Evidence for budget / GDP'],
])('localizes actual economic disclosure labels in %s while preserving numbers and original selectors', (lang, inflation, ratio) => {
  subject(<EconomicContextStrip ctx={{ gdp_billion_kes: 0, gdp_as_of: '2025-12-31', qualifications: { gdp: { total_national_gdp: nominalGdpReceipt } }, inflation_pct: 0, budget_to_gdp_pct: 0 }} />);
  fireEvent.click(screen.getByRole('button', { name: lang }));
  expect(evidence('Inflation').getByRole('button', { name: name => name.endsWith(inflation) })).toBeInTheDocument();
  expect(evidence('Budget / GDP').getByRole('button', { name: name => name.endsWith(ratio) })).toBeInTheDocument();
  expect(screen.getByText('KES 0B')).toBeInTheDocument();
});

it.each([
  ['sw', 'Ushahidi wa Deni la umma lililochapishwa', 'Ushahidi wa takwimu ya deni ikilinganishwa na GDP'],
  ['plain', 'Evidence for Published government debt', 'Evidence for debt compared with GDP'],
])('localizes the Home debt and ratio source labels in %s and retains published zero', (lang, loans, ratio) => {
  subject(<SummaryStrip />);
  fireEvent.click(screen.getByRole('button', { name: lang }));
  expect(evidence('published public debt').getByRole('button', { name: name => name.endsWith(loans) })).toBeInTheDocument();
  expect(evidence('debt-to-GDP observation').getByRole('button', { name: name => name.endsWith(ratio) })).toBeInTheDocument();
  expect(screen.getByText('0.0%')).toBeInTheDocument();
  expect(screen.getByText('KES 0')).toBeInTheDocument();
  expect(evidence('debt-to-GDP observation').getByText(/IMF/, { selector: 'dialog a' }))
    .toHaveAttribute('href', 'https://www.imf.org/external/datamapper/GGXWDG_NGDP@WEO/KEN');
});

it.each([
  ['sw', 'Ushahidi wa takwimu za bajeti ya Nairobi $& {name}', 'Ushahidi wa debt register operands'],
  ['plain', 'Evidence for Nairobi $& {name} budget observations', 'Evidence for debt register operands'],
])('uses only explicit display keys in %s and retains literal entity names and original selector labels', (lang, translated, raw) => {
  subject(<><FigureEvidence label='Nairobi $& {name} budget observations' labelKey='evidence.label.county_named' labelValues={{ name: 'Nairobi $& {name}' }} /><FigureEvidence label='debt register operands' /></>);
  expect(evidence('Nairobi $& {name} budget observations').getByRole('button', { name: name => name.endsWith('Evidence for Nairobi $& {name} budget observations') })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: lang }));
  expect(evidence('Nairobi $& {name} budget observations').getByRole('button', { name: name => name.endsWith(translated) })).toBeInTheDocument();
  expect(evidence('debt register operands').getByRole('button', { name: name => name.endsWith(raw) })).toBeInTheDocument();
});
