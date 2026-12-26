'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { readCorrectionsAvailability, type CorrectionsTransport } from '@/lib/api/corrections';

const Availability = createContext<CorrectionsTransport | null>(null);

export function CorrectionsAvailability({ transport, children }: {
  transport: CorrectionsTransport | null;
  children: ReactNode;
}) {
  const [admitted, setAdmitted] = useState<CorrectionsTransport | null>(null);
  useEffect(() => {
    if (transport === 'fixture') {
      setAdmitted(window.location.hostname === '127.0.0.1' ? transport : null);
      return;
    }
    if (transport !== 'live') return;
    let previous: AbortController | undefined;
    function check() {
      previous?.abort();
      const request = new AbortController();
      previous = request;
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(3500)]);
      void readCorrectionsAvailability(signal).then(ready => {
        if (!request.signal.aborted) setAdmitted(ready ? 'live' : null);
      });
    }
    check();
    window.addEventListener('focus', check);
    return () => {
      previous?.abort();
      window.removeEventListener('focus', check);
    };
  }, [transport]);

  return <Availability.Provider value={admitted === transport ? admitted : null}>{children}</Availability.Provider>;
}

export function useCorrectionsTransport() {
  return useContext(Availability);
}

export function useCorrectionsAvailable() {
  return useCorrectionsTransport() !== null;
}
