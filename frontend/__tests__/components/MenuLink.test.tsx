/** On 27 December 2026 one visit to a county page loaded 14 more pages in the background. */
import { render, screen, fireEvent } from '@testing-library/react';

const prefetches: Record<string, unknown> = {};
jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ prefetch, href, children, replace: _replace, ...rest }: any) => {
    prefetches[href] = prefetch;
    return <a href={href} {...rest}>{children}</a>;
  },
}));

import Footer from '@/components/Footer';
import MenuLink from '@/components/MenuLink';

beforeEach(() => { for (const key of Object.keys(prefetches)) delete prefetches[key]; });

it('does not load its page until someone points at it or touches it', () => {
  const entered = jest.fn();
  render(<MenuLink href='/debt' onPointerEnter={entered}>National debt</MenuLink>);
  expect(prefetches['/debt']).toBe(false);
  fireEvent.pointerEnter(screen.getByRole('link', { name: 'National debt' }));
  // null is Next's own setting: load early.
  expect(prefetches['/debt']).toBeNull();
  expect(entered).toHaveBeenCalledTimes(1);
});

it('no footer link loads its page just by being on the screen', () => {
  render(<Footer />);
  expect(Object.keys(prefetches)).toEqual(expect.arrayContaining(['/', '/sources', '/audits', '/about', '/corrections', '/terms']));
  expect(Object.values(prefetches).every(value => value === false)).toBe(true);
});
