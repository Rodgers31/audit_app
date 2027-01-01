'use client';

import { Fragment, type ReactNode } from 'react';
import { useAdmin } from '@/lib/auth/admin';
import { useAuth } from '@/lib/auth/AuthProvider';

/**
 * These pages hold other people's details. Nothing read, opened or typed by one
 * admin stays when another signs in, or when the role is taken away.
 */
export default function ForThisAdmin({ children }: { children: ReactNode }) {
  const { isAdmin } = useAdmin();
  const { user } = useAuth();
  return isAdmin && user?.id ? <Fragment key={user.id}>{children}</Fragment> : null;
}
