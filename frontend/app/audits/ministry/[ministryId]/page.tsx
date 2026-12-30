import { redirect } from 'next/navigation';
import { ministryAddress } from '../../oldAddress';

export default async function Page({ params }: { params: Promise<{ ministryId: string }> }) {
  redirect(await ministryAddress((await params).ministryId));
}
