import { useEffect, useRef, useState } from 'react';
import { answerLost, askReport, pressReport, somethingChanged, useShowReport, type OneReport, type Press } from '@/lib/admin/newReports';
import { whyRefused } from '@/lib/admin/runs';

const AGAIN = 3, WAIT = 3_000;
const pause = () => new Promise(done => setTimeout(done, WAIT));
const done = (report: OneReport, what: Press) => what === 'put-up' ? report.state === 'up' : report.state !== 'up';

/** `looking`: the answer got lost and we are asking what readers see. `dark`: that can't be told either. */
export type Lost = { what: Press; state: 'looking' | 'dark' | 'done' | 'not_done' };

/**
 * One press at a time, always with the `seen` of the report on the page. A lost
 * answer is neither yes nor no: the server is asked what is up, and that is said.
 */
export function usePress(report: OneReport, onChanged: () => void) {
  const show = useShowReport(report.id);
  const sending = useRef(false), here = useRef(true);
  const [busy, setBusy] = useState<Press | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const [lost, setLost] = useState<Lost | null>(null);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);

  async function look(what: Press) {
    setLost({ what, state: 'looking' });
    // The press may still be on its way, so "not done" is only believed after a few looks.
    for (let time = 1; time <= AGAIN && here.current; time++) {
      const found = await askReport(report.id).catch(() => null);
      if (found && done(found, what)) { show(found); setLost({ what, state: 'done' }); return; }
      if (found && found.seen !== report.seen) { setLost(null); onChanged(); return; }
      if (time === AGAIN) setLost({ what, state: found ? 'not_done' : 'dark' });
      else await pause();
    }
  }
  /** Two clicks are one press, and a press waits for the one before it. */
  async function once(what: Press, job: () => Promise<void>) {
    if (sending.current) return;
    sending.current = true;
    setBusy(what); setRefused(null);
    try { await job(); } finally { sending.current = false; setBusy(null); }
  }
  const press = (what: Press) => once(what, async () => {
    setLost(null);
    try { show(await pressReport(report.id, what, report.seen)); }
    catch (error) {
      if (somethingChanged(error)) onChanged();
      else if (answerLost(error)) await look(what);
      else setRefused(whyRefused(error) ?? 'The server didn’t take it, and didn’t say why.');
    }
  });
  return { press, busy, refused, lost, lookAgain: (what: Press) => once(what, () => look(what)) };
}
