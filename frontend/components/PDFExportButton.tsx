'use client';

import { useAuth } from '@/lib/auth/AuthProvider';
import { Download, Loader2, Lock } from 'lucide-react';
import { useCallback, useState } from 'react';

interface PDFExportButtonProps {
  /** Text for the button */
  label?: string;
  lockedLabel?: string;
  /** CSS selector identifying the printable region (defaults to <main>) */
  printSelector?: string;
  /** Document title for the PDF filename */
  documentTitle?: string;
  /** Show compact icon-only button */
  compact?: boolean;
  className?: string;
}

/**
 * Export-to-PDF button.
 *
 * Logged-in users can click to trigger a browser print dialog pre-configured
 * for PDF export. The `@media print` styles in globals.css handle the rest:
 *   - hides nav, footer, unnecessary chrome
 *   - applies clean typography on white background
 *
 * Unauthenticated users see a "Sign in to export" prompt which opens
 * the auth modal via the global custom event.
 */
export default function PDFExportButton({
  label = 'Export PDF',
  lockedLabel,
  printSelector = 'main',
  documentTitle,
  compact = false,
  className = '',
}: PDFExportButtonProps) {
  const { isAuthenticated } = useAuth();
  const [exporting, setExporting] = useState(false);

  const handleExport = useCallback(() => {
    if (!isAuthenticated) {
      window.dispatchEvent(new CustomEvent('open-auth-modal'));
      return;
    }

    setExporting(true);

    // Briefly set a data attribute for print CSS scoping
    const origTitle = document.title;
    if (documentTitle) document.title = documentTitle;

    // Add print-ready class for optional targeted printing
    document.body.classList.add('pdf-export-active');

    // Give browser a tick to repaint
    requestAnimationFrame(() => {
      window.print();

      // Cleanup after dialog closes
      const cleanup = () => {
        document.body.classList.remove('pdf-export-active');
        document.title = origTitle;
        setExporting(false);
      };

      // Print dialog is synchronous in most browsers
      setTimeout(cleanup, 500);
    });
  }, [isAuthenticated, documentTitle]);

  if (compact) {
    const actionLabel = isAuthenticated ? label : lockedLabel ?? 'Sign in to export PDF';
    return (
      <button
        onClick={handleExport}
        disabled={exporting}
        aria-label={actionLabel}
        title={actionLabel}
        className={`inline-grid min-h-11 min-w-11 place-items-center rounded-lg p-2 text-neutral-muted transition-colors ${
          isAuthenticated
            ? 'hover:text-gov-sage hover:bg-gov-sage/10'
            : 'hover:text-neutral-text'
        } disabled:opacity-50 ${className}`}>
        {exporting ? (
          <Loader2 className='w-4 h-4 animate-spin' />
        ) : isAuthenticated ? (
          <Download className='w-4 h-4' />
        ) : (
          <Lock className='w-4 h-4' />
        )}
      </button>
    );
  }

  return (
    <button
      onClick={handleExport}
      disabled={exporting}
      className={`inline-flex min-h-11 items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold text-neutral-text transition-colors border shadow-sm ${
        isAuthenticated
          ? 'bg-white/80 dark:bg-surface-elevated border-gov-sage/20 hover:bg-gov-sage/10'
          : 'bg-white/60 dark:bg-surface-elevated border-gov-sage/10 hover:bg-white/80 dark:bg-surface-elevated'
      } disabled:opacity-50 ${className}`}>
      {exporting ? (
        <Loader2 className='w-4 h-4 animate-spin' />
      ) : isAuthenticated ? (
        <Download className='w-4 h-4' />
      ) : (
        <Lock className='w-4 h-4' />
      )}
      {isAuthenticated ? label : lockedLabel ?? label}
    </button>
  );
}
