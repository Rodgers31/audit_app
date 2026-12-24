import { render, screen, within } from '@testing-library/react';
import { MESSAGES } from '@/lib/i18n/messages';
import { ABOUT_MESSAGES } from './messages';
import AboutPage from './page';

let mockLanguage = 'en';

jest.mock('@/lib/i18n/LangProvider', () => ({
  useLang: () => ({ lang: mockLanguage, t: (key: string) => key }),
}));

beforeEach(() => {
  mockLanguage = 'en';
});

it('presents supported practices, publishers and existing contact and policy destinations', () => {
  render(<AboutPage />);

  expect(screen.getByRole('heading', { level: 1, name: 'About AuditGava' })).toBeInTheDocument();
  expect(screen.getByText(/AuditGava is not part of the government/)).toBeInTheDocument();
  const practices = screen.getByRole('region', { name: 'How we work' });
  expect(within(practices).getAllByRole('listitem')).toHaveLength(3);
  expect(within(practices).getByText('Estimates have a label')).toBeInTheDocument();

  const sources = screen.getByRole('region', { name: 'Where the figures come from' });
  expect(within(sources).getAllByRole('term').map((term) => term.textContent)).toEqual([
    'Central Bank',
    'National Treasury',
    'Auditor-General',
    'Controller of Budget',
  ]);
  expect(within(sources).getByRole('link', { name: 'See all seven publishers' })).toHaveAttribute('href', '/sources');

  expect(screen.getByRole('link', { name: 'auditgava@gmail.com' })).toHaveAttribute('href', 'mailto:auditgava@gmail.com');
  expect(screen.getByRole('link', { name: 'Privacy policy' })).toHaveAttribute('href', '/privacy');
  expect(screen.getByRole('link', { name: 'Terms of use' })).toHaveAttribute('href', '/terms');
});

it('renders the About copy in Kiswahili', () => {
  mockLanguage = 'sw';

  render(<AboutPage />);

  expect(screen.getByRole('heading', { level: 1, name: 'Kuhusu AuditGava' })).toBeInTheDocument();
  expect(screen.getByRole('region', { name: 'Jinsi tunavyofanya kazi' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Tazama wachapishaji wote saba' })).toHaveAttribute('href', '/sources');
});

it('quotes the label readers see on an estimate', () => {
  const { en, sw } = ABOUT_MESSAGES.modelledDetail;
  const label = MESSAGES['evidence.status.modelled'];
  expect(en).toContain(`“${label.en.toLowerCase()}”`);
  expect(label.sw.toLowerCase()).toContain(sw.match(/“(.+)”/)![1]);
});
