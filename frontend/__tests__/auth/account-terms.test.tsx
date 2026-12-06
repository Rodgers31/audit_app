import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import AccountTermsAcceptance from '@/components/account/AccountTermsAcceptance';
import { accountTermsNotice, useSignupOffer, type SignupNotice } from '@/lib/auth/signupConsent';

jest.mock('@/lib/auth/signupConsent', () => ({
  accountTermsNotice: jest.fn(),
  useSignupOffer: jest.fn(),
}));

const NOTICE: SignupNotice = {
  version: 'synthetic-v1', language: 'en', wording: 'Synthetic account notice.',
  terms_version: 't1', terms_label: 'Test terms', terms_path: '/terms/t1',
  privacy_version: 'p1', privacy_label: 'Test privacy', privacy_path: '/privacy/p1',
  sha256: 'a'.repeat(64),
};
const retry = jest.fn();
const lookup = jest.mocked(accountTermsNotice);
const offer = jest.mocked(useSignupOffer);

beforeEach(() => jest.clearAllMocks());

it('keeps the signed-in agreement hidden while the catalogue is inactive', () => {
  offer.mockReturnValue({ offer: { active: false }, retry });
  render(<AccountTermsAcceptance accountId='expected-account' />);
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(lookup).not.toHaveBeenCalled();
});

it('records the displayed notice only after the current account agrees', async () => {
  offer.mockReturnValue({ offer: { active: true, notice: NOTICE }, retry });
  lookup.mockResolvedValueOnce(null).mockResolvedValueOnce(NOTICE.version);
  render(<AccountTermsAcceptance accountId='expected-account' />);
  expect(offer).toHaveBeenCalledWith('en', true, 'account');
  const checkbox = screen.getByRole('checkbox');
  const submit = screen.getByRole('button', { name: 'Record my agreement' });
  expect(checkbox).not.toBeChecked();
  expect(submit).toBeDisabled();
  fireEvent.click(checkbox);
  await waitFor(() => expect(submit).toBeEnabled());
  fireEvent.click(submit);
  expect(await screen.findByRole('status')).toHaveTextContent('Agreement recorded.');
  expect(lookup).toHaveBeenNthCalledWith(1, 'expected-account', expect.any(AbortSignal));
  expect(lookup).toHaveBeenNthCalledWith(2, 'expected-account', expect.any(AbortSignal), NOTICE);
});
