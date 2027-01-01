"use client";

import SmartBackLink from '@/lib/navigation/SmartBackLink';
import type { ReactNode } from 'react';
import { useInsideFrame } from './kit/page';
import styles from './admin.module.css';

/** A page from before the new frame. Inside a new page it leaves its own title out, and keeps the line under it, which can hold a live count. */
export default function AdminPageShell({ title, subtitle, back, children, className = '' }: {
  title: string; subtitle?: string; back?: { href: string; label: string }; children: ReactNode; className?: string;
}) {
  if (useInsideFrame()) {
    return (
      <div className={`${styles.page} ${styles.inside}`}>
        {subtitle && <p className={styles.insideLine}>{subtitle}</p>}
        <div className={`${styles.content} page-shell-content ${className}`}>{children}</div>
      </div>
    );
  }
  return <div className={styles.page}>
    <header className={styles.heading}>
      {back && <SmartBackLink href={back.href} className={styles.back}>← {back.label}</SmartBackLink>}
      <h1>{title}</h1>
      {subtitle && <p>{subtitle}</p>}
    </header>
    <div className={`${styles.content} page-shell-content ${className}`}>{children}</div>
  </div>;
}
