import { clock } from './nights';

/** Post times are Kenya's first, then the reader's own. Kenya is three hours ahead of UTC all year. */
export const KENYA = 'Africa/Nairobi';
const AHEAD = 3 * 3_600_000;

const form = (moment: string | Date, options: Intl.DateTimeFormatOptions, timeZone = KENYA) =>
  new Intl.DateTimeFormat('en-GB', { timeZone, ...options }).format(new Date(moment));

/** "6:00 pm" */
export const kenyaClock = (moment: string) => clock(moment, KENYA);
/** "1 November 2026" */
export const dayMonthYear = (moment: string) => form(moment, { day: 'numeric', month: 'long', year: 'numeric' });
/** "1 November" */
export const dayMonth = (moment: string) => form(moment, { day: 'numeric', month: 'long' });
/** "Tuesday 5 January" */
export const weekday = (moment: string) => form(moment, { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '');
/** "Tue 5 January, 6:00 pm" */
export const shortWhen = (moment: string) => `${form(moment, { weekday: 'short', day: 'numeric', month: 'long' }).replace(',', '')}, ${kenyaClock(moment)}`;
/** "Tue 5 Jan, 6:00 pm" */
export const shortDay = (moment: string) => `${form(moment, { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '')}, ${kenyaClock(moment)}`;
/** "January", or "January 2026" */
export const monthOf = (moment: string, year = false) => form(moment, { month: 'long', ...(year ? { year: 'numeric' as const } : {}) });
/** The date in Kenya, as 2027-01-05 */
export const kenyaDate = (moment: string | Date) => new Date(new Date(moment).getTime() + AHEAD).toISOString().slice(0, 10);

/** "9:00 am for you", with the day when it is another one there. Nothing when the reader's clock is the same as Kenya's. */
export function yourClock(moment: string, timeZone?: string): string | null {
  const zone = timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const theirs = { clock: clock(moment, zone), day: form(moment, { weekday: 'long' }, zone) };
  if (theirs.clock === kenyaClock(moment) && theirs.day === form(moment, { weekday: 'long' })) return null;
  return `${theirs.clock}${theirs.day === form(moment, { weekday: 'long' }) ? '' : ` on ${theirs.day}`} for you`;
}

/** A date and a clock in Kenya, such as 2027-01-05 and 18:00, as the moment they are. Nothing when they aren't a real date and time. */
export function fromKenya(date: string, clock: string): Date | null {
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || !/^\d\d:\d\d$/.test(clock)) return null;
  const moment = new Date(`${date}T${clock}:00+03:00`);
  return Number.isNaN(moment.getTime()) || kenyaDate(moment) !== date ? null : moment;
}
