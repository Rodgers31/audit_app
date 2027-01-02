'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { readCorrectionsAvailability } from '@/lib/api/corrections';

const Availability = createContext(false);

/** Tells every page whether "Report a mistake" is open. `transport` is `null` when the website was built without it. */
export function CorrectionsAvailability({ transport, children }: { transport: 'live' | null; children: ReactNode }) {
  const built = transport !== null;
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!built) return;
    let previous: AbortController | undefined;
    function check() {
      previous?.abort();
      const request = new AbortController();
      previous = request;
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(3500)]);
      void readCorrectionsAvailability(signal).then(form => {
        if (!request.signal.aborted) setOpen(form !== null);
      });
    }
    check();
    window.addEventListener('focus', check);
    return () => {
      previous?.abort();
      window.removeEventListener('focus', check);
    };
  }, [built]);

  return <Availability.Provider value={built && open}>{children}</Availability.Provider>;
}

export const useCorrectionsAvailable = () => useContext(Availability);
