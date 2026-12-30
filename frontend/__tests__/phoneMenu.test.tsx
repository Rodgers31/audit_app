import '@testing-library/jest-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import PhoneMenu from '@/components/phone-menu/PhoneMenu';

const show = (signedIn: boolean | null, onSignIn = jest.fn()) => {
  render(<QueryClientProvider client={new QueryClient()}>
    <PhoneMenu ref={null} pathname='/counties' signedIn={signedIn} onSignIn={onSignIn} onClose={jest.fn()} onLeave={jest.fn()} />
  </QueryClientProvider>);
  return onSignIn;
};

it('has "Sign in" when signed out, "My account" when signed in, and neither until we know', () => {
  const onSignIn = show(false);
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  expect(onSignIn).toHaveBeenCalled();
  expect(screen.queryByRole('link', { name: 'My account' })).not.toBeInTheDocument();
});

it('links to the account page when signed in', () => {
  show(true);
  expect(screen.getByRole('link', { name: 'My account' })).toHaveAttribute('href', '/account');
  expect(screen.queryByRole('button', { name: 'Sign in' })).not.toBeInTheDocument();
});

it('claims nothing while the sign-in is still being checked', () => {
  show(null);
  expect(screen.queryByRole('link', { name: 'My account' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Sign in' })).not.toBeInTheDocument();
});
