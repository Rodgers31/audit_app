'use client';

import { useLang } from '@/lib/i18n/LangProvider';
import type { Lang } from '@/lib/i18n/messages';
import { PHONE_MENU_MESSAGES as copy } from '@/lib/i18n/messages/phoneMenu';
import { X } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useId, type MouseEvent, type Ref } from 'react';
import MenuLink from '../MenuLink';
import frame from '../Navigation.module.css';
import ThemeToggle from '../ThemeToggle';
import styles from './PhoneMenu.module.css';
import { MENU_ART } from './pictures';

const PublicSearch = dynamic(() => import('../search/PublicSearch'), { loading: () => <div className={styles.field} /> });

const PAGES = [
  { href: '/', id: 'home', line: 'homeLine', holds: [] },
  { href: '/debt', id: 'debt', line: 'debtLine', holds: ['/debt'] },
  { href: '/budget', id: 'budget', line: 'budgetLine', holds: ['/budget'] },
  { href: '/counties', id: 'counties', line: 'countiesLine', holds: ['/counties'] },
  { href: '/transparency', id: 'money', line: 'moneyLine', holds: ['/transparency'] },
  { href: '/audits', id: 'audits', line: 'auditsLine', holds: ['/audits', '/accountability'] },
  { href: '/learn', id: 'learn', line: 'learnLine', holds: ['/learn'] },
] as const;

const SMALL = [
  { href: '/learn/glossary', id: 'words' },
  { href: '/sources', id: 'sources' },
  { href: '/corrections', id: 'corrections' },
  { href: '/about', id: 'about' },
] as const;

const LANGUAGES: { value: Lang; text: string; language: string }[] = [
  { value: 'en', text: 'English', language: 'en' },
  { value: 'sw', text: 'Kiswahili', language: 'sw' },
  { value: 'plain', text: 'Plain English', language: 'en' },
];

/** The menu on phones and tablets. Navigation owns opening, focus, scrolling and the back button. */
export default function PhoneMenu({ ref, pathname, signedIn, onSignIn, onClose, onLeave }: {
  ref: Ref<HTMLDivElement>;
  pathname: string;
  /** null while we find out */
  signedIn: boolean | null;
  onSignIn: () => void;
  /** Close and stay on this page */
  onClose: () => void;
  /** Close because another page is opening */
  onLeave: () => void;
}) {
  const { lang, setLang, t } = useLang();
  const group = useId();

  function plainLink(event: MouseEvent<HTMLElement>) {
    const modified = event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey;
    return modified ? null : (event.target as Element).closest('a');
  }

  // A link to this very page only closes the menu. It has to be caught before the link acts.
  function stay(event: MouseEvent<HTMLElement>) {
    if (plainLink(event)?.href !== window.location.href) return;
    event.preventDefault();
    onClose();
  }

  // Close after the link has acted: a link taken off the page first would load the whole site again.
  // Links here replace the entry the open menu added, so Back returns to the page the reader was on.
  function leave(event: MouseEvent<HTMLElement>) {
    if (plainLink(event)) onLeave();
  }

  return (
    <div ref={ref} id='auditgava-mobile-menu' role='dialog' aria-modal='true' aria-label={t('shell.mobile_nav')} tabIndex={-1}
      className={`${styles.menu} bg-gov-sand dark:bg-surface-sunken`} onClickCapture={stay} onClick={leave}>
      <div className={styles.head}>
        <MenuLink href='/' replace className={styles.brand}>
          <span aria-hidden='true' className='grid h-9 w-9 shrink-0 place-items-center rounded border-l-[3px] border-gov-copper bg-gov-dark font-display text-xl font-bold text-white'>AG</span>
          <span className={styles.wordmark}>AuditGava</span>
        </MenuLink>
        <div className={styles.actions}>
          {signedIn === null ? null : signedIn
            ? <MenuLink href='/account' replace className={styles.control}>{copy.myAccount[lang]}</MenuLink>
            : <button type='button' className={styles.control} onClick={onSignIn}>{t('shell.sign_in')}</button>}
          <button type='button' className={styles.control} aria-label={t('shell.close_menu')} onClick={onClose}>
            <X size={18} aria-hidden='true' />{copy.close[lang]}
          </button>
        </div>
      </div>
      <div aria-hidden='true' className={frame.flag} />
      <div className={styles.scroll}>
        <PublicSearch menu={{
          pages: [...PAGES, ...SMALL].map(({ href, id }) => ({ href, title: copy[id][lang] })),
          children: <>
            <nav aria-label={copy.pages[lang]} className={styles.pages}>
              {PAGES.map(({ href, id, line, holds }) => {
                const exact = pathname === href;
                const here = exact || holds.some(path => pathname.startsWith(`${path}/`));
                return (
                  <MenuLink key={href} href={href} replace aria-current={exact ? 'page' : here ? 'true' : undefined}>
                    {MENU_ART[id]}
                    <span><span className={styles.name}><b>{copy[id][lang]}</b>{here && <i>{copy.here[lang]}</i>}</span><small>{copy[line][lang]}</small></span>
                    <svg width='9' height='14' viewBox='0 0 9 14' fill='none' stroke='currentColor' strokeWidth='2' aria-hidden='true' className={styles.arrow}><path d='M1.5 1.5L7 7l-5.5 5.5' /></svg>
                  </MenuLink>
                );
              })}
            </nav>
            <div className={styles.small}>
              {SMALL.map(({ href, id }) => (
                <MenuLink key={href} href={href} replace aria-current={pathname === href ? 'page' : undefined}><span>{copy[id][lang]}</span></MenuLink>
              ))}
            </div>
            <div className={styles.settings}>
              <div role='radiogroup' aria-label={t('lang.label')} className={styles.languages}>
                {LANGUAGES.map(({ value, text, language }) => (
                  <label key={value}>
                    <input type='radio' name={group} value={value} checked={lang === value} onChange={() => setLang(value)} />
                    <span lang={language}>{text}</span>
                  </label>
                ))}
              </div>
              <ThemeToggle className='shrink-0' />
            </div>
          </>,
        }} />
      </div>
    </div>
  );
}
