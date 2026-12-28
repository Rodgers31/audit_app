'use client';

import { useAuth } from '@/lib/auth/AuthProvider';
import { useLang } from '@/lib/i18n/LangProvider';
import type { TranslationKey } from '@/lib/i18n/messages';
import { ACCOUNT_MESSAGES } from '@/lib/i18n/messages/account';
import { PUBLIC_SEARCH_MESSAGES } from '@/lib/i18n/messages/publicSearch';
import { Menu, Search, X } from 'lucide-react';
import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import AuthModal from './AuthModal';
import LangSwitcher from './LangSwitcher';
import MenuLink from './MenuLink';
import PhoneMenu from './phone-menu/PhoneMenu';
import styles from './Navigation.module.css';
import ThemeToggle from './ThemeToggle';

const PublicSearch = dynamic(() => import('./search/PublicSearch'));

const PRIMARY: { href: string; name: TranslationKey }[] = [
  { href: '/debt', name: 'shell.debt' },
  { href: '/budget', name: 'shell.budget' },
  { href: '/counties', name: 'shell.counties' },
  { href: '/transparency', name: 'shell.transparency' },
  { href: '/audits', name: 'shell.audits_short' },
  { href: '/learn', name: 'shell.learn' },
];
/** Marks the history entry the open menu adds, so the phone's back button closes the menu. */
const MENU_ENTRY = 'auditgavaMenu';
const subscribeToHydration = () => () => {};
const hydratedSnapshot = () => true;
const serverSnapshot = () => false;

const ACCOUNT_LINKS = [
  { href: '/account', name: 'shell.account_settings' },
  { href: '/account?tab=watchlist', name: 'shell.watchlist' },
  { href: '/account?tab=alerts', name: 'shell.alerts' },
] as const;

function KiswahiliOffer() {
  const { ready, setLang, t } = useLang();
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!ready || !navigator.languages.some(language => /^sw(?:-|$)/i.test(language))) return;
    try {
      setVisible(!localStorage.getItem('auditgava-lang') && !localStorage.getItem('auditgava-sw-offer'));
    } catch {
      setVisible(true);
    }
  }, [ready]);
  if (!visible) return null;

  const choose = (language: 'en' | 'sw') => {
    setLang(language);
    setVisible(false);
    try { localStorage.setItem('auditgava-sw-offer', '1'); } catch { /* Choice remains in memory. */ }
  };

  return (
    <aside lang='sw' className='public-language-offer border-b border-neutral-border bg-gov-dark py-3 text-gov-cream'>
      <div className='mx-auto flex max-w-screen-xl flex-wrap items-center gap-2 px-4 text-sm sm:px-6'>
        <p className='min-w-0 grow basis-full font-semibold sm:basis-auto'>{t('shell.sw_offer')}</p>
        <button type='button' className='audit-control max-w-full border-gov-cream/40 bg-gov-cream text-gov-dark hover:bg-white' onClick={() => choose('sw')}>{t('shell.use_sw')}</button>
        <button type='button' className='audit-control max-w-full border-gov-cream/40 text-gov-cream hover:bg-white/10' onClick={() => choose('en')}>{t('shell.keep_english')}</button>
      </div>
    </aside>
  );
}

export default function Navigation() {
  const pathname = usePathname() ?? '';
  const privateShell = ['/admin', '/status'].some(route => pathname === route || pathname.startsWith(`${route}/`));
  return privateShell ? null : <PublicNavigation pathname={pathname} />;
}

function PublicNavigation({ pathname }: { pathname: string }) {
  const { user, isAuthenticated, isLoading, logout } = useAuth();
  const hydrated = useSyncExternalStore(subscribeToHydration, hydratedSnapshot, serverSnapshot);
  const { lang, t } = useLang();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [authRequired, setAuthRequired] = useState(false);
  const mobileToggle = useRef<HTMLButtonElement>(null);
  const mobilePanel = useRef<HTMLDivElement>(null);
  const searchToggle = useRef<HTMLButtonElement>(null);
  const searchDialog = useRef<HTMLDialogElement>(null);
  const account = useRef<HTMLDetailsElement>(null);
  const language = useRef<HTMLDetailsElement>(null);
  const searchLabel = PUBLIC_SEARCH_MESSAGES.label[lang];

  /** Closes the menu where it was opened, and takes back the entry it added. */
  function closeMenu() {
    setMobileOpen(false);
    if (window.history.state?.[MENU_ENTRY]) window.history.back();
  }

  useEffect(() => {
    const openAuth = () => {
      setMobileOpen(false);
      searchDialog.current?.close();
      if (language.current) language.current.open = false;
      setAuthOpen(true);
    };
    // A page that needs an account sends the reader to /?authRequired=1.
    if (new URLSearchParams(window.location.search).get('authRequired') === '1') {
      setAuthRequired(true);
      openAuth();
    }
    window.addEventListener('open-auth-modal', openAuth);
    return () => window.removeEventListener('open-auth-modal', openAuth);
  }, []);

  useEffect(() => {
    setMobileOpen(false);
    if (searchDialog.current?.open) searchDialog.current.close();
    if (account.current) account.current.open = false;
  }, [pathname]);

  useEffect(() => {
    if (!mobileOpen) return;
    const controls = () => Array.from(mobilePanel.current?.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input[type="search"], input[type="radio"]:checked',
    ) ?? []);
    // The menu itself, not the search box: focus there would open the phone's keyboard.
    mobilePanel.current?.focus({ preventScroll: true });
    const bodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const keys = (event: KeyboardEvent) => {
      // The search box takes the first Escape when something is typed.
      if (event.key === 'Escape' && !event.defaultPrevented && !event.isComposing) closeMenu();
      if (event.key !== 'Tab') return;
      const focusable = controls();
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) return;
      if (event.shiftKey && (document.activeElement === first || document.activeElement === mobilePanel.current)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    const toggle = mobileToggle.current;
    const resize = new ResizeObserver(() => {
      if (!toggle?.getClientRects().length) closeMenu();
    });
    if (toggle) resize.observe(toggle);
    const back = () => setMobileOpen(false);
    window.addEventListener('popstate', back);
    document.addEventListener('keydown', keys);

    return () => {
      document.body.style.overflow = bodyOverflow;
      window.removeEventListener('popstate', back);
      document.removeEventListener('keydown', keys);
      resize.disconnect();
      mobileToggle.current?.focus({ preventScroll: true });
    };
  }, [mobileOpen]);

  function openMenu() {
    if (!window.history.state?.[MENU_ENTRY]) window.history.pushState({ ...window.history.state, [MENU_ENTRY]: true }, '');
    setMobileOpen(true);
  }

  function openSearch() {
    searchToggle.current?.focus();
    searchDialog.current?.showModal();
    setSearchOpen(true);
  }

  function closeSearch() {
    setSearchOpen(false);
    const toggle = searchToggle.current?.getClientRects().length ? searchToggle : mobileToggle;
    toggle.current?.focus();
  }

  // Money not accounted for keeps its old address, but it is one of the audit pages.
  const active = (href: string) => [href, ...(href === '/audits' ? ['/accountability'] : [])]
    .some(path => pathname === path || pathname.startsWith(`${path}/`));
  function signIn() {
    if (mobileOpen) closeMenu();
    if (language.current) language.current.open = false;
    setAuthOpen(true);
  }
  function signOut() {
    logout();
    if (account.current) account.current.open = false;
    setMobileOpen(false);
  }

  return (
    <>
      <header className={`${styles.header} fixed inset-x-0 top-0 z-50 isolate bg-surface-base`}>
        <div className={`${styles.bar} mx-auto flex h-16 max-w-[80rem] items-stretch justify-between gap-2 px-4 sm:px-6`}>
          <MenuLink href='/' className='flex shrink-0 items-center gap-2'>
            <span aria-hidden='true' className='grid h-9 w-9 shrink-0 place-items-center rounded border-l-[3px] border-gov-copper bg-gov-dark font-display text-xl font-bold text-white'>AG</span>
            <span className={`${styles.wordmark} leading-none`}>
              <span className='block font-display text-[22px] font-bold uppercase'>AuditGava</span>
              <span aria-hidden='true' className={`${styles.brandLine} mt-1 text-audit-label leading-none text-neutral-muted`}>{t('shell.brand_line')}</span>
            </span>
          </MenuLink>
          <nav aria-label={t('shell.primary_nav')} className={`${styles.desktop} ${styles.primary} min-w-0 items-stretch justify-center`}>
            {PRIMARY.map(({ href, name }) => (
              <MenuLink key={href} href={href} aria-current={active(href) ? 'page' : undefined}
                className={`grid min-h-11 place-items-center border-b-[3px] border-t-[3px] border-t-transparent px-1.5 xl:px-2.5 text-center text-sm font-semibold hover:bg-surface-sunken ${active(href) ? 'border-b-signal-good' : 'border-b-transparent'}`}>
                {t(name)}
              </MenuLink>
            ))}
          </nav>
          <div className={`${styles.desktop} shrink-0 items-center gap-2`}>
            <details ref={language} className='group relative' onKeyDown={event => {
              if (event.key === 'Escape') {
                event.currentTarget.open = false;
                event.currentTarget.querySelector('summary')?.focus();
              }
            }}>
              <summary className='audit-control cursor-pointer list-none px-2'>{t('lang.label')}</summary>
              <div className='audit-panel absolute right-0 top-full mt-1 w-max max-w-[calc(100vw-2rem)] p-3 shadow-elevated'><LangSwitcher /></div>
            </details>
            <ThemeToggle />
            {!isLoading && (isAuthenticated && user ? (
              <details ref={account} className='relative' onBlur={event => {
                if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
              }} onKeyDown={event => {
                if (event.key === 'Escape') {
                  event.currentTarget.open = false;
                  event.currentTarget.querySelector('summary')?.focus();
                }
              }}>
                <summary aria-label={t('shell.account')} className='audit-control min-w-11 cursor-pointer list-none px-1'>
                  {(user.display_name || user.email || '?').charAt(0).toUpperCase()}
                </summary>
                <div className='audit-panel absolute right-0 top-full mt-1 w-60 p-3 text-sm shadow-elevated'>
                  <p className='truncate font-semibold'>{user.display_name || t('shell.citizen')}</p>
                  <p className='truncate text-neutral-muted'>{user.email}</p>
                  {ACCOUNT_LINKS.map(({ href, name }) => <MenuLink className='audit-receipt flex' href={href} key={href}>{t(name)}</MenuLink>)}
                  <button type='button' className='audit-control' onClick={signOut}>{t('shell.sign_out')}</button>
                </div>
              </details>
            ) : <button type='button' className='audit-control px-2' onClick={signIn}>{t('shell.sign_in')}</button>)}
            <button ref={searchToggle} type='button' className='audit-control min-w-11 px-0'
              disabled={!hydrated} onClick={openSearch} aria-haspopup='dialog' aria-label={searchLabel}>
              <Search size={19} aria-hidden='true' />
            </button>
          </div>
          <button ref={mobileToggle} type='button' className={`${styles.mobileToggle} audit-control shrink-0 self-center`}
            disabled={!hydrated} onClick={() => mobileOpen ? closeMenu() : openMenu()} aria-expanded={mobileOpen}
            aria-controls={mobileOpen ? 'auditgava-mobile-menu' : undefined} aria-label={t(mobileOpen ? 'shell.close_menu' : 'shell.open_menu')}>
            <Menu size={19} aria-hidden='true' /> {t('shell.menu')}
          </button>
        </div>
        <div aria-hidden='true' className={styles.flag} />
      </header>
      <KiswahiliOffer />

      <dialog ref={searchDialog} aria-label={searchLabel} onClose={closeSearch} onKeyDown={event => {
        if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
          event.preventDefault();
          event.currentTarget.close();
        }
      }}
        className='mx-auto mt-20 max-h-[calc(100dvh-6rem)] w-[calc(100%-2rem)] max-w-xl overflow-y-auto overscroll-contain rounded border border-neutral-border bg-surface-base text-neutral-text shadow-elevated backdrop:bg-gov-dark/55'>
        <div className='flex justify-end px-3 pt-3'>
          <button type='button' className='audit-control min-w-11 px-0'
            aria-label={PUBLIC_SEARCH_MESSAGES.close[lang]} onClick={() => searchDialog.current?.close()}>
            <X size={20} aria-hidden='true' />
          </button>
        </div>
        {searchOpen && <PublicSearch autoFocus onNavigate={() => searchDialog.current?.close()} />}
      </dialog>

      {mobileOpen && <PhoneMenu ref={mobilePanel} pathname={pathname} signedIn={isLoading ? null : isAuthenticated}
        onSignIn={signIn} onClose={closeMenu} onLeave={() => setMobileOpen(false)} />}
      <AuthModal isOpen={authOpen} onClose={() => { setAuthOpen(false); setAuthRequired(false); }}
        next={authRequired ? '/account' : pathname || '/'} line={authRequired ? ACCOUNT_MESSAGES.signInAccount[lang] : undefined} />
    </>
  );
}
