'use client';

import { captureException } from '@sentry/nextjs';
import { Component, type ReactNode } from 'react';

/** Keep a failed lazy section from replacing its page with an application error. */
export default class SectionErrorBoundary extends Component<
  { children: ReactNode; fallback: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    if (process.env.NEXT_PUBLIC_SENTRY_DSN) captureException(error);
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
