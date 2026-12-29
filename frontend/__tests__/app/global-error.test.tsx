import { render, screen } from '@testing-library/react';
import GlobalError from '@/app/global-error';

const captureException = jest.fn();
let where = { pathname: '/debt', id: undefined as string | undefined };
jest.mock('@sentry/nextjs', () => ({ captureException: (error: Error) => captureException(error) }));
jest.mock('next/navigation', () => ({ usePathname: () => where.pathname, useParams: () => ({ id: where.id }) }));

const show = (error: Error) => render(<GlobalError error={error} />, { container: document });

describe('when a page fails completely', () => {
  beforeEach(() => { where = { pathname: '/debt', id: undefined }; localStorage.clear(); });

  it('says so, and offers another try and a way home', () => {
    show(Object.assign(new Error('Loading chunk 8152 failed.'), { name: 'ChunkLoadError' }));
    expect(screen.getByRole('heading', { name: 'This page didn’t load' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Try again. If it still doesn’t load, go to the home page.');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
    expect(screen.getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/');
    expect(document.body).not.toHaveTextContent('Application error');
  });

  it('keeps the county page’s own words when only its loading was cut short', () => {
    where = { pathname: '/counties/kisumu', id: 'kisumu' };
    show(new Error('Connection closed.'));
    expect(screen.getByRole('heading', { name: 'County details' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'All counties' })).toHaveAttribute('href', '/counties');
  });
});
