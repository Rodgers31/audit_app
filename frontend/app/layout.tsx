import { CorrectionsAvailability } from '@/components/corrections/CorrectionsAvailability';
import { builtCorrectionsTransport } from './corrections/draft-mode';
import Footer from '@/components/Footer';
import Navigation from '@/components/Navigation';
import { AuthProvider } from '@/lib/auth/AuthProvider';
import { WatchlistProvider } from '@/lib/auth/WatchlistProvider';
import { LangProvider } from '@/lib/i18n/LangProvider';
import NavTrailTracker from '@/lib/navigation/NavTrailTracker';
import WakePage from '@/lib/navigation/WakePage';
import { QueryProvider } from '@/lib/react-query/QueryProvider';
import { Suspense } from 'react';
import PrivacyCollectors from '@/components/PrivacyCollectors';
import type { Metadata } from 'next';
import Script from 'next/script';
import { HISTORY_BRIDGE_BOOTSTRAP } from '@/lib/navigation/historyBridge';
import './globals.css';
import { barlowCondensed, ibmPlexMono, publicSans } from './fonts';

const publicDescription = 'Explore Kenya’s national debt, budgets, county spending and audit findings from official records.';

export const metadata: Metadata = {
  title: {
    default: 'AuditGava — Kenya Public Money Tracker',
    template: '%s | AuditGava',
  },
  description: publicDescription,
  keywords: [
    'government',
    'transparency',
    'audit',
    'kenya',
    'budget',
    'spending',
    'national debt',
    'county finances',
  ],
  metadataBase: new URL('https://auditgava.com'),
  openGraph: {
    title: 'AuditGava — Kenya Public Money Tracker',
    description: publicDescription,
    url: 'https://auditgava.com',
    siteName: 'AuditGava',
    images: [
      {
        url: '/og-image.png',
        width: 1536,
        height: 1024,
        alt: 'AuditGava — Kenya Public Money Tracker',
      },
    ],
    locale: 'en_KE',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'AuditGava — Kenya Public Money Tracker',
    description: publicDescription,
    images: ['/og-image.png'],
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  // Derive API origin once so preconnect/dns-prefetch can warm the TCP + TLS
  // handshake before the first React Query fetch fires on the client.
  const apiUrl = process.env.NEXT_PUBLIC_API_URL || '';
  let apiOrigin = '';
  try {
    if (apiUrl) apiOrigin = new URL(apiUrl).origin;
  } catch {
    // Swallow URL parse errors — falls back to no preconnect.
  }
  return (
    <html lang='en' className={`${publicSans.variable} ${barlowCondensed.variable} ${ibmPlexMono.variable}`} suppressHydrationWarning>
      <head>
        <Script id='auditgava-history-bridge' strategy='beforeInteractive'>
          {HISTORY_BRIDGE_BOOTSTRAP}
        </Script>
        {/* No-flash dark-mode bootstrap.
            Runs synchronously BEFORE the body paints so the right
            ``dark`` class is on <html> from the very first frame —
            otherwise dark-mode users would see a flash of light
            chrome before React hydrates ThemeToggle and applies the
            class. Reads localStorage["theme"] for an explicit
            choice; otherwise follows ``prefers-color-scheme``.
            Wrapped in try/catch because localStorage can throw in
            private-mode Safari. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var s=localStorage.getItem('theme');var sysDark=window.matchMedia('(prefers-color-scheme: dark)').matches;var dark=s==='dark'||(s!=='light'&&sysDark);if(dark)document.documentElement.classList.add('dark');}catch(e){}})();`,
          }}
        />
        {apiOrigin && (
          <>
            <link rel='preconnect' href={apiOrigin} crossOrigin='anonymous' />
            <link rel='dns-prefetch' href={apiOrigin} />
          </>
        )}
      </head>
      <body
        className='auditgava-ui bg-gov-sand antialiased'
        suppressHydrationWarning>
        {/* Skip-to-main link. Sighted users never see this (sr-only
            until focused); keyboard users can jump past the fixed
            header in one Tab press. The main landmark can receive focus
            when the skip link is activated. */}
        <a
          href='#main-content'
          className='sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-[100] focus:bg-gov-forest focus:text-white focus:px-4 focus:py-2 focus:rounded-lg focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-white'>
          Skip to main content
        </a>
        <QueryProvider>
          <LangProvider>
            <AuthProvider>
              <WatchlistProvider>
                {/* Records every client-side navigation into sessionStorage
                    so "back" links on detail pages can decide whether
                    to pop history (restoring state) or push a fresh URL. */}
                <Suspense fallback={null}>
                  <NavTrailTracker />
                  <WakePage />
                </Suspense>
                <CorrectionsAvailability transport={builtCorrectionsTransport()}>
                  <Navigation />
                  <main id='main-content' tabIndex={-1} className='relative z-[1]'>
                    {children}
                  </main>
                  <Footer />
                </CorrectionsAvailability>
              </WatchlistProvider>
            </AuthProvider>
          </LangProvider>
        </QueryProvider>
        <Suspense fallback={null}>
          <PrivacyCollectors />
        </Suspense>
      </body>
    </html>
  );
}
