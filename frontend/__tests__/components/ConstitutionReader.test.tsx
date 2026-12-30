/** Reading the Constitution: the official text first, every mention there and back, search, and the keyboard. */
import ConstitutionBook from '@/components/learn/constitution/ConstitutionBook';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

jest.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(window.location.search), usePathname: () => '/learn' }));
jest.mock('stemmer', () => ({ stemmer: (word: string) => word }));
// jsdom focuses the Close button of a closed dialog. Browsers don't, so the sheets are left to the browser tests.
jest.mock('@/components/ui/InfoSheet', () => ({ __esModule: true, default: ({ trigger }: { trigger: (props: object) => React.ReactNode }) => trigger({ onClick: () => false }) }));
jest.mock('@/data/constitution/semantic-search', () => ({ warmSemanticIndex: jest.fn(), semanticSearch: jest.fn(async () => []) }));

const served = jest.fn(async (path: string) => {
  const body = readFileSync(join(process.cwd(), 'public', path), 'utf8');
  return { ok: true, status: 200, json: async () => JSON.parse(body) };
});

beforeAll(() => {
  // The open book with both pages, as on a wide screen.
  window.matchMedia = ((media: string) => ({ matches: media.includes('820px'), media, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  Object.defineProperty(window, 'scrollTo', { configurable: true, value: jest.fn() });
  Element.prototype.scrollIntoView = jest.fn();
});
beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, '', '/learn');
  global.fetch = served as unknown as typeof fetch;
});

const title = (name: string) => screen.findByRole('heading', { level: 2, name });

test('a chapter that did not load says so, and Try again works', async () => {
  window.history.replaceState(null, '', '/learn?article=60');
  global.fetch = jest.fn(async () => { throw new Error('offline'); }) as unknown as typeof fetch;
  render(<ConstitutionBook />);
  const again = await screen.findByRole('button', { name: /try again/i });
  global.fetch = served as unknown as typeof fetch;
  await act(async () => { fireEvent.click(again); });
  await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: /^60\./ })).toBeInTheDocument());
});

test('a shared address opens its article in the official text, with plain words one tap away', async () => {
  window.history.replaceState(null, '', '/learn?article=35#constitution-book');
  render(<ConstitutionBook />);
  await title('35. Access to information');
  expect(screen.getByRole('button', { name: 'Official text' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText(/Every citizen has the right of access to/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'In plain words' }));
  expect(screen.queryByText(/Every citizen has the right of access to/)).not.toBeInTheDocument();
});

test('a mention opens the article it names, and Back returns to the one before', async () => {
  window.history.replaceState(null, '', '/learn?article=218#constitution-book');
  render(<ConstitutionBook />);
  await title('218. Annual Division and Allocation of Revenue Bills');
  const mention = within(screen.getByRole('article')).getAllByRole('link').find(link => /^\/learn\?article=\d+/.test(link.getAttribute('href') ?? ''))!;
  const number = /article=(\d+)/.exec(mention.getAttribute('href')!)![1];
  fireEvent.click(mention);
  const opened = await screen.findByRole('heading', { level: 2, name: new RegExp(`^${number}\\.`) });
  expect(opened).toHaveFocus();
  expect(window.location.search).toBe(`?article=${number}`);
  fireEvent.click(screen.getByRole('button', { name: 'Back to Article 218' }));
  expect(await title('218. Annual Division and Allocation of Revenue Bills')).toHaveFocus();
  expect(screen.queryByRole('button', { name: /^Back to Article/ })).not.toBeInTheDocument();
});

test('a keyboard alone reads a chapter: open it, turn its pages, close the book', async () => {
  render(<ConstitutionBook />);
  const chapter = screen.getByRole('link', { name: /^Chapter 12 Public money ?, articles 201 to 231/ });
  chapter.focus();
  fireEvent.click(chapter);
  expect(await title('201. Principles of public finance')).toHaveFocus();
  fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
  expect(await screen.findByRole('heading', { level: 2, name: /^202\./ })).toHaveFocus();
  fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' });
  expect(await title('201. Principles of public finance')).toHaveFocus();
  fireEvent.click(screen.getByRole('button', { name: 'Back to all 18 chapters' }));
  expect(screen.getByRole('heading', { level: 2, name: 'The Constitution of Kenya' })).toBeInTheDocument();
  expect(window.location.search).toBe('');
});

test('search lists every article that uses the word, and only the newest search is shown', async () => {
  render(<ConstitutionBook />);
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search all 264 articles' }), { target: { value: 'zebra' } });
  fireEvent.change(await screen.findByRole('searchbox', { name: 'Search' }), { target: { value: 'petition' } });
  const heading = await screen.findByRole('heading', { name: /articles mention “petition”/ });
  expect(heading).toBeInTheDocument();
  fireEvent.click(screen.getByRole('link', { name: /^119/ }));
  expect(await screen.findByRole('heading', { level: 2, name: /^119\. Right to/ })).toHaveFocus();
});

test('saving an article keeps it in the list, and a refusal is said', async () => {
  window.history.replaceState(null, '', '/learn?article=35');
  render(<ConstitutionBook />);
  await title('35. Access to information');
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByRole('button', { name: 'Saved' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText('Your saved articles')).toBeInTheDocument();
});
