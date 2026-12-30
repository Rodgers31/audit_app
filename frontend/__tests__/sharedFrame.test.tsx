import '@testing-library/jest-dom';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const auth = { authUser: null as null | { id: string }, user: null, isAuthenticated: false, isLoading: false, login: jest.fn(), logout: jest.fn(), sendSignInLink: jest.fn() };
jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: () => auth }));
jest.mock('@/components/account/AccountDashboard', () => ({ __esModule: true, default: () => <p>Private dashboard</p> }));
jest.mock('@/components/account/AccountTermsAcceptance', () => ({ __esModule: true, default: () => null }));
jest.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ replace: jest.fn(), push: jest.fn() }), notFound: () => { throw new Error('NEXT_NOT_FOUND'); } }));

import AccountPage from '@/app/account/page';
import AuthModal from '@/components/AuthModal';
import KitPreviewPage from '@/app/kit-preview/page';
import CorrectionsPage from '@/components/corrections/CorrectionsPage';
import { CHANGED_FIGURES } from '@/data/corrections';
import { correctionPrefill } from '@/lib/corrections/contracts';
import { Skeleton } from '@/components/ui/Skeleton';

// This test browser has no dialogs of its own.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };

beforeEach(() => { auth.authUser = null; auth.sendSignInLink.mockReset().mockResolvedValue(undefined); auth.logout.mockReset(); });

describe('the account page', () => {
  it('stays put when signed out, says why, and sends a sign-in link that comes back here', async () => {
    render(<AccountPage />);
    expect(screen.getByRole('heading', { name: 'Sign in to see your account' })).toBeInTheDocument();
    expect(screen.queryByText(/follow counties/)).not.toBeInTheDocument();
    expect(screen.queryByText('Private dashboard')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'reader@example.test' } });
    fireEvent.click(screen.getByRole('button', { name: 'Email me a sign-in link' }));
    await waitFor(() => expect(auth.sendSignInLink).toHaveBeenCalledWith('reader@example.test', '/account'));
  });

  it('has a way to sign out', () => {
    auth.authUser = { id: 'u1' };
    render(<AccountPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(auth.logout).toHaveBeenCalled();
  });
});

it('ties each name in the sign-in panel to its field, and says why it opened', () => {
  render(<AuthModal isOpen onClose={jest.fn()} line='Sign in to see your account' />);
  const panel = screen.getByRole('dialog', { name: 'Sign in to see your account' });
  expect(within(panel).queryByText(/follow counties/)).not.toBeInTheDocument();
  expect(within(panel).getByLabelText('Email')).toBeInTheDocument();
  fireEvent.click(within(panel).getByRole('button', { name: 'Use a password instead' }));
  expect(within(panel).getByLabelText('Password')).toHaveAttribute('type', 'password');
});

describe('Corrections', () => {
  const target = correctionPrefill(undefined, undefined);

  it('says there are none yet, with a way to report a wrong figure, while nothing is live', () => {
    render(<CorrectionsPage target={target} transport={null} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Corrections' })).toBeInTheDocument();
    expect(screen.getByText('No corrections yet. Tell us if a figure is wrong.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Report a wrong figure' })).toHaveAttribute('href', 'mailto:auditgava@gmail.com');
  });

  it('shows an entry only once it has the day the right figure went live', () => {
    const [first, second] = CHANGED_FIGURES;
    render(<CorrectionsPage target={target} transport={null} changed={[{ ...first, live: '2026-12-22' }, second]} />);
    expect(within(screen.getByRole('listitem')).getByText(first.what.en)).toBeInTheDocument();
    expect(screen.queryByText(second.what.en)).not.toBeInTheDocument();
    expect(screen.queryByText(/No corrections yet/)).not.toBeInTheDocument();
  });
});

it('opens with the ordinary title when nobody sent the reader', () => {
  render(<AuthModal isOpen onClose={jest.fn()} />);
  expect(screen.getByRole('dialog', { name: 'Sign in to follow counties' })).toBeInTheDocument();
});

it('keeps the page of shared parts off every built site', () => {
  expect(process.env.NODE_ENV).not.toBe('development');
  expect(() => KitPreviewPage()).toThrow('NEXT_NOT_FOUND');
});

it('tints loading blocks from the page’s cream, not cold grey', () => {
  const { container } = render(<Skeleton className='h-4' />);
  expect(container.innerHTML).toContain('--kit-empty');
  expect(container.innerHTML).not.toMatch(/gray/);
});

const files = (folder: string): string[] => readdirSync(folder, { withFileTypes: true }).flatMap(entry =>
  entry.isDirectory() ? files(join(folder, entry.name)) : [join(folder, entry.name)]);
const read = (folder: string) => files(join(process.cwd(), folder)).map(path => [path, readFileSync(path, 'utf8')] as const);

it('says nothing smaller than 13px in the shared parts', () => {
  for (const [path, text] of [...read('components/kit'), ...read('components/phone-menu')]) {
    if (path.endsWith('.css')) for (const [, size, unit] of Array.from(text.matchAll(/font(?:-size)?:[^;]*?([\d.]+)(px|rem)/g))) {
      expect([path, Number(size) * (unit === 'rem' ? 16 : 1) >= 13]).toEqual([path, true]);
    }
    expect([path, /\btext-xs\b|text-\[1[012]px\]/.test(text)]).toEqual([path, false]);
  }
});

it('never says "withheld" in the shared parts', () => {
  for (const [path, text] of read('components/kit')) expect([path, /withheld/i.test(text)]).toEqual([path, false]);
});
