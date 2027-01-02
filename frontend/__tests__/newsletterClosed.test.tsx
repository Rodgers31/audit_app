/** The newsletter box came off the site on 1 January 2027 (#937). Its links must not stay behind. */
import { act, render, screen } from '@testing-library/react';
import Footer from '@/components/Footer';
import { LangProvider } from '@/lib/i18n/LangProvider';
import { unsubscribeMessages } from '@/app/newsletter/unsubscribe/messages';
import { confirmation } from '@/lib/i18n/messages/consent';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

it.each(['en', 'sw', 'plain'])('the footer has no newsletter link in %s', async lang => {
  localStorage.setItem('auditgava-lang', lang);
  const { container } = render(<LangProvider><Footer /></LangProvider>);
  await act(async () => {});
  expect(screen.getAllByRole('link').length).toBeGreaterThan(8);
  expect(container.querySelector('a[href*="newsletter"]')).toBeNull();
  expect(container.textContent).not.toMatch(/newsletter|jarida/i);
});

it('the way back from an old newsletter email is Home, by name and by address', () => {
  expect(confirmation.back).toEqual(unsubscribeMessages.home);
  const source = readFileSync(join(process.cwd(), 'app/newsletter/confirm/route.ts'), 'utf8');
  expect(source).toContain('<a href="/" rel="noreferrer">');
  expect(source).not.toContain('#newsletter');
});
