'use client';

import { useState } from 'react';
import { Button } from '@/components/kit';
import { useAuth } from '@/lib/auth/AuthProvider';
import { DEBT_PAGE } from '@/lib/i18n/messages/debtPage';
import { usePageWords } from '@/lib/i18n/pageWords';

/** Saves the page as a PDF through the browser's own print window. As before, only for people who are signed in. */
export function DownloadButton({ fileName }: { fileName: string }) {
  const word = usePageWords(DEBT_PAGE);
  const { isAuthenticated } = useAuth();
  const [busy, setBusy] = useState(false);

  function download() {
    if (!isAuthenticated) {
      window.dispatchEvent(new CustomEvent('open-auth-modal'));
      return;
    }
    setBusy(true);
    const title = document.title;
    document.title = fileName;
    document.body.classList.add('pdf-export-active');
    requestAnimationFrame(() => {
      window.print();
      setTimeout(() => {
        document.body.classList.remove('pdf-export-active');
        document.title = title;
        setBusy(false);
      }, 500);
    });
  }
  return <Button onClick={download} disabled={busy} aria-label={isAuthenticated ? undefined : word('downloadLocked')}>{word('download')}</Button>;
}
