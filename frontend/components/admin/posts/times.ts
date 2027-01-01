import { resolveCivilTime } from '@/components/admin/social/socialDocument';

/** Kenya keeps one time all year, three hours ahead of the world's. */
export const KENYA = 'Africa/Nairobi';
const HOUR = 3_600_000;

const clockIn = (moment: number, timeZone?: string) =>
  new Date(moment).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone }).toLowerCase();
const weekday = (moment: number, timeZone?: string) => new Date(moment).toLocaleDateString('en-GB', { weekday: 'long', timeZone });
const fullDay = (moment: number, timeZone?: string) => {
  const part = (options: Intl.DateTimeFormatOptions) => new Date(moment).toLocaleDateString('en-GB', { ...options, timeZone });
  return `${weekday(moment, timeZone)} ${part({ day: 'numeric', month: 'long' })}`;
};

/** "Tuesday 5 January, 6:00 pm in Kenya. 9:00 am for you". The second half is left out for a reader on Kenya's time. */
export function kenyaFirst(utc: string, mine?: string): string {
  const moment = Date.parse(utc), there = `${fullDay(moment, KENYA)}, ${clockIn(moment, KENYA)} in Kenya`;
  const sameDay = weekday(moment, KENYA) === weekday(moment, mine);
  if (sameDay && clockIn(moment, KENYA) === clockIn(moment, mine)) return there;
  return `${there}. ${sameDay ? '' : `${weekday(moment, mine)}, `}${clockIn(moment, mine)} for you`;
}
/** "Tuesday at 6:00 pm in Kenya", or with the date when it is more than six days away. */
export function shortKenya(utc: string, now = Date.now()): string {
  const moment = Date.parse(utc);
  return `${moment - now < 6 * 24 * HOUR ? weekday(moment, KENYA) : fullDay(moment, KENYA)} at ${clockIn(moment, KENYA)} in Kenya`;
}
/** The next working day at 6 pm in Kenya, when people there are home and reading. Written as the day and time there. */
export function suggestedTime(now = Date.now()): string {
  const day = new Date(now + 3 * HOUR);
  do day.setUTCDate(day.getUTCDate() + 1); while ([0, 6].includes(day.getUTCDay()));
  return `${day.toISOString().slice(0, 10)}T18:00`;
}
/** A saved day and time as a moment, when it can only mean one. */
export const momentOf = (localTime: string, timeZone: string): string | null => {
  const { candidates } = resolveCivilTime(localTime, timeZone);
  return candidates.length === 1 ? candidates[0].utc : null;
};
