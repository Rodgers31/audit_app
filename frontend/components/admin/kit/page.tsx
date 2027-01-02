'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { createContext, useContext, useLayoutEffect, useRef, type ReactNode } from 'react';
import { Box, Page, PageHeader } from '@/components/kit';
import ThemeToggle from '@/components/ThemeToggle';
import { addressOf, type AdminPath } from '@/lib/admin/addresses';
import { useWaiting } from '@/lib/admin/waiting';
import { Badge } from './parts';
import { LoadingShape } from './states';
import { TABS, type AdminTab, type Section } from './tabs';
import type { Waiting } from './types';
import styles from './kit.module.css';

const TAB_COUNT_WORDS = { posts_to_check: 'to check', findings_held_back: 'held back', new_reports: 'waiting' } as const;

/** The section's tabs. The open one is scrolled into view on a phone. */
function Tabs({ items, current, label, waiting, still = false }: {
  items: readonly AdminTab[]; current: string; label: string; waiting?: Waiting; still?: boolean;
}) {
  const strip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const open = strip.current?.querySelector<HTMLElement>('[aria-current]');
    if (strip.current && open) strip.current.scrollLeft = open.offsetLeft - (strip.current.clientWidth - open.offsetWidth) / 2;
  }, [current]);
  const inside = (tab: AdminTab) => <>{tab.label}{tab.waits && <Badge keep count={waiting?.[tab.waits]?.count} what={TAB_COUNT_WORDS[tab.waits]} />}</>;
  const Strip = still ? 'div' : 'nav';
  return (
    <Strip aria-label={still ? undefined : label} className={styles.tabs}>
      <div ref={strip}>
        {items.map(tab => still
          ? <span key={tab.href} data-current={tab.href === current || undefined}>{inside(tab)}</span>
          : <Link key={tab.href} href={tab.href} aria-current={tab.href === current ? 'page' : undefined}>{inside(tab)}</Link>)}
      </div>
    </Strip>
  );
}

const sectionTabs = (section: Section) => section === 'today' ? [] : TABS[section];

/**
 * One admin page: the title, its line, the way back, the actions and the tabs.
 * `at` is its address as written in lib/admin/addresses.ts, which holds the
 * title and says whether it has tabs, so the shape shown first is the same size.
 */
export function AdminPage({ at, title, line, crumbs, actions, children }: {
  at: AdminPath;
  /** For a title that depends on the data. `null` while it loads. */
  title?: string | null;
  line?: ReactNode;
  crumbs?: readonly { label: string; href: string }[];
  actions?: ReactNode;
  children: ReactNode;
}) {
  const address = addressOf(at)!;
  const { data: waiting } = useWaiting();
  const shown = title ?? address.title;
  return (
    <Page
      header={<PageHeader title={shown ?? 'Loading…'} line={line ?? address.line} crumbs={crumbs ?? address.crumbs} actions={actions} />}
      tabs={address.tabs && <Tabs items={sectionTabs(address.section)} current={at} label={`${address.title} sections`} waiting={waiting} />}>
      {address.section === 'settings' ? <><div className={styles.settings}>{children}</div><YourAccount /></> : children}
    </Page>
  );
}

/** At the foot of every Settings page: your own account, and light or dark. */
function YourAccount() {
  return <div className={styles.account}><Link href='/account'>Account</Link><ThemeToggle /></div>;
}

/** What shows while we check that the reader is an admin: the page's own title and tabs, and nothing private. */
export function AdminPageShape() {
  const path = usePathname() ?? '';
  const address = addressOf(path);
  const shape = <LoadingShape label='Loading' />;
  if (!address) return <div className={styles.unknown}>{shape}</div>;
  return (
    <Page
      header={<PageHeader title={address.title ?? 'Loading…'} line={address.line} crumbs={address.crumbs} />}
      tabs={address.tabs && <Tabs still items={sectionTabs(address.section)} current={address.path} label='' />}>
      <Box caption='This page'>{shape}</Box>
    </Page>
  );
}

/* ── Today's pages, until their own change replaces them ── */

const Inside = createContext(false);
/** True for a page shown inside another one's title and tabs. It then leaves out its own. */
export const useInsideFrame = () => useContext(Inside);

/** A page from before the new frame, shown inside it. */
export function TodaysPage({ children }: { children: ReactNode }) {
  return <Inside.Provider value>{children}</Inside.Provider>;
}
