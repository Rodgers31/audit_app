import { cache } from 'react';
import { correctionsUiEnabled, readBackendCorrectionsAvailability, type OpenForm } from '@/lib/api/corrections';

/** What the frame around every page is told: was the website built with the form? */
export const builtCorrectionsTransport = () => correctionsUiEnabled ? 'live' as const : null;

/** Is the website built with the form, and told to show it? Both have to say so. */
export const websiteShowsTheForm = () => correctionsUiEnabled && process.env.AUDITGAVA_CORRECTIONS_ENABLED === 'true';

/** The form is open when the website shows it and the server takes reports. Anything else is closed. */
export const openForm = cache(async (): Promise<OpenForm | null> =>
  websiteShowsTheForm() ? readBackendCorrectionsAvailability(AbortSignal.timeout(2500)) : null);
