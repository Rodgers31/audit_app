'use client';

import AccountDashboard from '@/components/account/AccountDashboard';
import AccountTermsAcceptance from '@/components/account/AccountTermsAcceptance';
import AuthModal from '@/components/AuthModal';
import SignInForm from '@/components/account/SignInForm';
import { Box, Button, Page, PageHeader } from '@/components/kit/parts';
import { Loading } from '@/components/kit/states';
import SectionNavigation from '@/components/layout/SectionNavigation';
import { useAuth } from '@/lib/auth/AuthProvider';
import { useLang } from '@/lib/i18n/LangProvider';
import { ACCOUNT_MESSAGES as copy } from '@/lib/i18n/messages/account';
import { useMemo, useState } from 'react';

export default function AccountPage() {
  const { authUser, isLoading, logout } = useAuth();
  const { lang, t } = useLang();
  const [registering, setRegistering] = useState(false);
  const sections = useMemo(() => [
    { id: 'account-details', label: copy.details[lang] },
    { id: 'account-watchlist', label: copy.watchlist[lang] },
    { id: 'account-alerts', label: copy.alerts[lang] },
  ], [lang]);

  // Nothing private is on this page until there is an account, so a signed-out reader stays here.
  return (
    <Page header={<PageHeader title={copy.title[lang]} />}>
      {isLoading ? <Loading label={copy.loading[lang]} />
        : authUser ? (
          <SectionNavigation sections={sections}>
            <div className='page-shell-content min-w-0'>
              <AccountDashboard key={authUser.id} accountId={authUser.id} />
              <AccountTermsAcceptance key={`terms:${authUser.id}`} accountId={authUser.id} />
              <div className='mt-6'><Button onClick={() => { void logout(); }}>{t('shell.sign_out')}</Button></div>
            </div>
          </SectionNavigation>
        ) : (
          <div className='w-full max-w-[596px]'>
            <Box title={copy.signInTitle[lang]}>
              <SignInForm next='/account' line={copy.signInAccount[lang]} onRegister={() => setRegistering(true)} />
            </Box>
            <AuthModal isOpen={registering} initialMode='register' next='/account' onClose={() => setRegistering(false)} />
          </div>
        )}
    </Page>
  );
}
