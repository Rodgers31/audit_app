import { render, screen, within } from '@testing-library/react';
import TermsPage from './page';
import { TermsDraft } from './TermsDraft';
import ArchivedTermsPage from './2026-03-01/page';
import DecemberTerms from './2026-12-05/page';

describe('Terms of Use', () => {
  it('serves the current published terms on the public route', () => {
    render(<TermsPage />);

    expect(screen.getByRole('heading', { level: 1, name: 'Terms of Use' })).toBeInTheDocument();
    expect(screen.getByText('5 December 2026')).toHaveAttribute('datetime', '2026-12-05');
    expect(screen.getByRole('link', { name: 'MIT License' })).toHaveAttribute('href', 'https://github.com/Rodgers31/audit_app/blob/main/LICENSE');
    expect(screen.getByRole('link', { name: 'View the 1 March 2026 copy' })).toHaveAttribute('href', '/terms/2026-03-01');
    const summary = screen.getByRole('region', { name: 'The short version' });
    expect(within(summary).getAllByRole('listitem')).toHaveLength(5);
    const contents = screen.getByRole('navigation', { name: 'Contents' });
    const article = screen.getByRole('article', { name: 'Full Terms of Use' });
    const headings = within(article).getAllByRole('heading', { level: 3 });
    expect(headings).toHaveLength(11);
    expect(within(contents).getAllByRole('link').map(link => link.getAttribute('href')))
      .toEqual(headings.map(heading => `#${heading.id}`));
    expect(screen.queryByText('Draft for review')).not.toBeInTheDocument();
  });

  it('shows the review draft with a short summary and no confirmed dates', () => {
    render(<TermsDraft />);

    expect(screen.getByRole('heading', { level: 1, name: 'Terms of Use' })).toBeInTheDocument();
    expect(screen.getByText('Draft for review')).toBeVisible();
    const summary = screen.getByRole('region', { name: 'The short version' });
    expect(within(summary).getAllByRole('listitem')).toHaveLength(5);
    expect(within(summary).getByText('Read the full terms below for details.')).toBeVisible();
    expect(screen.getByText('[last updated date]')).toBeVisible();
    expect(screen.getByText('[date]')).toBeVisible();
    expect(screen.getByText('[2.0]')).toBeVisible();
  });

  it('links every numbered contents entry to its focusable heading', () => {
    render(<TermsDraft />);

    const contents = screen.getByRole('navigation', { name: 'Contents' });
    expect(within(contents).getAllByRole('link')).toHaveLength(14);
    const headings = screen.getAllByRole('heading', { level: 3 });
    expect(headings).toHaveLength(14);
    headings.forEach((heading, index) => {
      expect(heading.textContent).toMatch(new RegExp(`^${index + 1}\\.`));
      const link = within(contents).getByRole('link', { name: heading.textContent ?? '' });
      expect(link).toHaveAttribute('href', `#${heading.id}`);
      expect(heading).toHaveAttribute('tabindex', '-1');
    });
  });

  it('keeps the unconfirmed routes bracketed and links the approved content licence', () => {
    render(<TermsDraft />);

    expect(screen.getByText('[auditgava.com/corrections]').closest('a')).toBeNull();
    expect(screen.getByText('[corrections@domain]').closest('a')).toBeNull();
    expect(screen.getByText('[legal@domain]').closest('a')).toBeNull();
    expect(screen.getByRole('link', { name: /Creative Commons Attribution/ })).toHaveAttribute('href', 'https://creativecommons.org/licenses/by/4.0/');
    expect(screen.getByRole('link', { name: 'Previous version' })).toHaveAttribute(
      'href', '/terms/2026-03-01'
    );
  });

  it('identifies the previous document as the 1 March 2026 archive', () => {
    const { rerender } = render(<TermsPage />);
    const publishedBody = screen.getByRole('article', { name: 'Full Terms of Use' }).textContent;
    rerender(<DecemberTerms />);
    expect(screen.getByRole('article', { name: 'Full Terms of Use' }).textContent).toBe(publishedBody);
    rerender(<ArchivedTermsPage />);

    expect(screen.getByRole('heading', { level: 1, name: 'Terms of Use archive' })).toBeVisible();
    screen.getAllByText('1 March 2026').forEach(date => expect(date).toHaveAttribute('datetime', '2026-03-01'));
  expect(screen.getAllByText('1 March 2026')).toHaveLength(2);
      expect(screen.getByRole('heading', { name: '11. Contact' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'See the current Terms of Use' })).toHaveAttribute(
      'href', '/terms'
    );
    expect(screen.getByText(/The AuditGava platform code is open source/)).toBeVisible();
    expect(screen.queryByRole('link', { name: 'MIT License' })).not.toBeInTheDocument();
  });
});
