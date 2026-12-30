/**
 * The county tabs list the findings the Auditor-General's report itself heads
 * "Unaccounted …" or "Loss of Funds" (issue #233), and never print a total the
 * API doesn't give. The page of all these findings is checked in
 * audits/pages.test.tsx and audits/pickedFacts.test.ts.
 */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import UnaccountedFindings from '@/components/accountability/UnaccountedFindings';
import type { UnaccountedCase } from '@/types';

// One of the cases production derives (prod clone, 2026-09-26), verbatim.
const NAROK: UnaccountedCase = {
  finding_id: 2996,
  entity: 'County Executive of Narok',
  county_name: 'Narok County',
  county_slug: 'narok-county',
  entity_id: 30,
  entity_type: 'county',
  title: 'Unaccounted Expenditure on Transfers to Polytechnics',
  excerpt: 'The statement of receipts and payments reflects an expenditure of Kshs.727,165,8…',
  heading: 'Basis for Adverse Opinion',
  fiscal_year: 'FY2020/21',
  page_ref: 'p.322',
  source: {
    document_id: 2395,
    title: 'REPORT-OF-THE-AUDITOR-GENERAL-FOR-THE-COUNTY-GOVERNMENTS-FOR-THE-YEAR-2020-2021-_VOLUME-I-COUNTY-EXECUTIVES.pdf',
    publisher: 'Office of the Auditor-General',
    url: 'https://www.oagkenya.go.ke/wp-content/uploads/2023/02/VOL-I.pdf',
    page_url: 'https://www.oagkenya.go.ke/wp-content/uploads/2023/02/VOL-I.pdf#page=322',
  },
};
describe('the county-tab list', () => {
  it('renders titles and pages, and no amount', () => {
    render(<UnaccountedFindings cases={[NAROK]} />);
    expect(screen.getByText('“Unaccounted Expenditure on Transfers to Polytechnics”')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /report p\.322/ })).toHaveAttribute('href', NAROK.source.page_url);
    expect(screen.queryByText(/KES/)).toBeNull();
    expect(screen.getByText('County Executive of Narok:')).toBeInTheDocument();
    expect(screen.getByText(/1 finding\(s\) the Auditor-General headed/)).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('county.unaccounted.');
  });

  it('renders nothing when the county has no such finding', () => {
    const { container } = render(<UnaccountedFindings cases={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});

it('keeps old links usable through the canonical unaccounted-funds route', async () => {
  const config = require('../../next.config.js');
  await expect(config.redirects()).resolves.toContainEqual({
    source: '/accountability/missing-funds',
    destination: '/accountability/unaccounted-funds',
    permanent: true,
  });
});
