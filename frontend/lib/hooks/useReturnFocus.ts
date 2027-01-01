'use client';

import { useEffect, useState } from 'react';

/** For a dialog that is taken away when it closes: the keyboard goes back to what opened it. */
export function useReturnFocus() {
  const [opener] = useState(() => typeof document === 'undefined' ? null : document.activeElement as HTMLElement | null);
  useEffect(() => () => { if (opener?.isConnected) opener.focus(); }, [opener]);
}
