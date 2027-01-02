import { redirect } from 'next/navigation';

/** Moved. A link to one load's check still opens that load. */
export default async function Page({ searchParams }: { searchParams: Promise<{ domain?: string | string[]; job?: string | string[] }> }) {
  const { domain, job } = await searchParams;
  const kept = new URLSearchParams();
  if (typeof domain === 'string' && /^[a-z_]{1,100}$/.test(domain)) kept.set('domain', domain);
  if (typeof job === 'string' && /^[1-9]\d{0,9}$/.test(job)) kept.set('job', job);
  redirect(`/admin/settings/drafts${kept.size ? `?${kept}` : ''}`);
}
