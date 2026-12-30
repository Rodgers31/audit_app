import { render, screen, within } from '@testing-library/react';
import { createHash } from 'node:crypto';
import ArchivedPrivacyPage from './2026-10-22/page';
import ArchivedPrivacyWithSentryDisclosurePage from './2026-10-22-sentry-disclosure/page';
import PrivacyPage from './page';
import { PrivacyDraft } from './PrivacyDraft';

test('serves the published Privacy Policy until the review draft is approved', () => {
  render(<PrivacyPage />);
  expect(screen.getByRole('heading', { level: 1, name: 'Privacy Policy' })).toBeVisible();
  expect(screen.getByText('22 October 2026')).toHaveAttribute('datetime', '2026-10-22');
  expect(screen.getByRole('link', { name: 'View the 22 October 2026 copy' })).toHaveAttribute('href', '/privacy/2026-10-22');
  const summary = screen.getByRole('region', { name: 'The short version' });
  expect(within(summary).getAllByRole('listitem')).toHaveLength(5);
  const contents = screen.getByRole('navigation', { name: 'Contents' });
  const article = screen.getByRole('article', { name: 'Full Privacy Policy' });
  const headings = within(article).getAllByRole('heading', { level: 3 });
  expect(headings).toHaveLength(10);
  expect(within(contents).getAllByRole('link').map(link => link.getAttribute('href')))
    .toEqual(headings.map(heading => `#${heading.id}`));
  expect(screen.queryByText('Draft for review')).not.toBeInTheDocument();
});

test('lists all twelve draft sections and keeps unconfirmed details visible', () => {
  render(<PrivacyDraft />);
  expect(screen.getByText('Draft for review')).toBeVisible();
  expect(screen.getByText('[last updated date]')).toBeVisible();
  expect(screen.getByText('[date]')).toBeVisible();
  expect(screen.getByText('[2.0]')).toBeVisible();
  const contact = screen.getAllByText('[privacy@domain]');
  expect(contact.every(element => element.closest('a') == null)).toBe(true);

  const summary = screen.getByRole('region', { name: 'The short version' });
  expect(within(summary).getAllByRole('listitem')).toHaveLength(5);
  const contents = screen.getByRole('navigation', { name: 'Contents' });
  const article = screen.getByRole('article', { name: 'Full draft of the Privacy Policy' });
  expect(within(article).getByText(/your browser stores its article number on your device/)).toBeVisible();
  const headings = within(article).getAllByRole('heading', { level: 3 });
  expect(headings).toHaveLength(12);
  expect(within(contents).getAllByRole('link')).toHaveLength(12);
  for (const heading of headings) {
    expect(within(contents).getByRole('link', { name: heading.textContent ?? '' }))
      .toHaveAttribute('href', `#${heading.id}`);
    expect(heading).toHaveAttribute('tabindex', '-1');
  }
  expect(screen.getByRole('link', { name: 'Previous version' })).toHaveAttribute('href', '/privacy/2026-10-22');
});

test('archives the original dated policy with a link to the current document', () => {
  const { rerender } = render(<PrivacyPage />);
  const normalize = (text: string | null) => text?.replace(/\s+/g, ' ').trim();
  const sentryDisclosure = 'We use Sentry to receive technical error reports, such as the app version and the code location of a failure. We configure those reports to exclude account details, credentials, and request bodies.';
  const publishedBody = normalize(screen.getByRole('article', { name: 'Full Privacy Policy' }).textContent);
  expect(publishedBody).toContain(sentryDisclosure);
  rerender(<ArchivedPrivacyPage />);
  expect(screen.getByRole('heading', { level: 1, name: 'Privacy Policy archive' })).toBeVisible();
  screen.getAllByText('22 October 2026').forEach(date => expect(date).toHaveAttribute('datetime', '2026-10-22'));
  expect(screen.getAllByText('22 October 2026')).toHaveLength(2);
  expect(screen.getByRole('link', { name: 'See the current Privacy Policy' })).toHaveAttribute('href', '/privacy');
  const archivedBody = normalize(screen.getByRole('article', { name: 'Full Privacy Policy' }).textContent);
  expect(archivedBody).toBe(publishedBody?.replace(sentryDisclosure + ' ', ''));
});

test('freezes the published body and links in a distinct dated edition with the Sentry disclosure', () => {
  function policyContents() {
    const summary = screen.getByRole('region', { name: 'The short version' });
    const article = screen.getByRole('article', { name: 'Full Privacy Policy' });
    return [summary, ...Array.from(article.querySelectorAll('section'))].map(section => ({
      text: section.textContent?.replace(/\s+/g, ' ').trim(),
      links: Array.from(section.querySelectorAll('a'), link => [link.textContent, link.getAttribute('href')]),
    }));
  }

  const { rerender } = render(<PrivacyPage />);
  const published = policyContents();
  rerender(<ArchivedPrivacyWithSentryDisclosurePage />);
  expect(screen.getByRole('heading', { level: 1, name: 'Privacy Policy archive' })).toBeVisible();
  expect(screen.getByText('This copy includes the Sentry disclosure added after 22 October 2026.')).toBeVisible();
  expect(screen.getByRole('link', { name: 'See the current Privacy Policy' })).toHaveAttribute('href', '/privacy');
  const archived = policyContents();
  expect(archived).toEqual(published);
  expect(createHash('sha256').update(JSON.stringify(archived)).digest('hex')).toBe(
    '7e3047d9c1b6bdb361deebd0db766b860135af68dbc1d2b7f3d7b995049585c7',
  );
});
