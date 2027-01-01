import { redirect } from 'next/navigation';

/** This page moved. Old links still open the same person. */
export default async function Page({ params }: { params: Promise<{ userId: string }> }) {
  redirect(`/admin/settings/people?person=${encodeURIComponent((await params).userId)}`);
}
