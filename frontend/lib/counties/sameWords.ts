import type { Lang } from '@/lib/i18n/messages';

/** English and Kiswahili. The plain English is the English: it is written to be plain. */
export const same = (en: string, sw: string): Record<Lang, string> => ({ en, sw, plain: en });
