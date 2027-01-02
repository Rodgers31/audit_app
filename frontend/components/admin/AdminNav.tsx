'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Icon } from '@/components/admin/kit/icons';
import { useInsideFrame } from '@/components/admin/kit/page';
import { Badge } from '@/components/admin/kit/parts';
import { MENU } from '@/components/admin/kit/tabs';
import { sectionOf } from '@/lib/admin/addresses';
import { useWaiting } from '@/lib/admin/waiting';
import styles from './admin.module.css';

const Logo = () => <>
  <span className={styles.logoMark} aria-hidden='true'>AG</span>
  <span className={styles.logoWords}><span>AuditGava</span>{' '}<span>Admin</span></span>
</>;

/**
 * The admin's own header and, on a phone, the bar along the bottom. Both hold
 * the same five items. `still` is the shape shown before we know who is asking:
 * the same size, with nothing to press and no count.
 */
export default function AdminNav({ still = false }: { still?: boolean }) {
  const path = usePathname();
  const current = path ? sectionOf(path) : null;
  // A page from before this frame draws its own menu. Inside another page it must not.
  if (useInsideFrame()) return null;
  if (still) {
    return <>
      <header className={styles.bar}><div className={styles.barIn}><span className={styles.logo}><Logo /></span></div><div className={styles.flag} aria-hidden='true' /></header>
      <div className={styles.bottomBar} aria-hidden='true' />
    </>;
  }
  return <Menu current={current} />;
}

function Menu({ current }: { current: string | null }) {
  const { data: waiting } = useWaiting();
  const count = waiting?.posts_to_check?.count;
  return <>
    <header className={styles.bar}>
      <div className={styles.barIn}>
        <Link href='/admin' className={styles.logo}><Logo /></Link>
        <nav aria-label='Admin' className={styles.menu}>
          {MENU.map(({ section, label, href }) => (
            <Link key={section} href={href} aria-current={section === current ? 'page' : undefined}>
              {label}{section === 'posts' && <Badge keep count={count} what='to check' />}
            </Link>
          ))}
        </nav>
        <a href='/' target='_blank' rel='noopener' className={styles.seeSite}>See the site<Icon name='out' size={15} /><span className='sr-only'>, opens in a new tab</span></a>
      </div>
      <div className={styles.flag} aria-hidden='true' />
    </header>
    <nav aria-label='Admin' className={styles.bottomBar}>
      {MENU.map(({ section, label, href }) => (
        <Link key={section} href={href} aria-current={section === current ? 'page' : undefined}>
          <Icon name={section} size={20} />{label}{section === 'posts' && <span className={styles.bottomCount}><Badge count={count} what='to check' /></span>}
        </Link>
      ))}
    </nav>
  </>;
}
