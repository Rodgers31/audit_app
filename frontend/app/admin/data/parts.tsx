import type { ReactNode } from 'react';
import { Icon } from '@/components/admin/kit';
import { Button } from '@/components/kit';
import type { Part } from '@/lib/admin/sources';
import styles from './data.module.css';

export const UNKNOWN = 'We can’t tell right now';

/** Opens a page outside ours, with the drawn arrow. */
export function Out({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target='_blank' rel='noopener noreferrer' className={styles.out}>
      {children}<Icon name='out' size={16} /><span className='sr-only'>, opens in a new tab</span>
    </a>
  );
}

/** Which part of a long list this is, and the way to the rest. Nothing when it all fits. */
export function Pager({ part, what, onPage }: { part: Omit<Part<unknown>, 'items'> & { items: unknown[] }; what: string; onPage: (page: number) => void }) {
  if (part.page === 1 && !part.has_more) return null;
  const start = (part.page - 1) * part.page_size;
  return (
    <nav aria-label={what} className={styles.pager}>
      <span>{start + 1} to {start + part.items.length} of {part.total}</span>
      <Button onClick={() => onPage(part.page - 1)} disabled={part.page === 1}>Back</Button>
      <Button onClick={() => onPage(part.page + 1)} disabled={!part.has_more}>Next</Button>
    </nav>
  );
}
