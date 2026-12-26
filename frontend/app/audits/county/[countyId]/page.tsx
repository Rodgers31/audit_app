import { redirect } from 'next/navigation';
import { countyAddress } from '../../oldAddress';

export default async function Page({ params }: { params: Promise<{ countyId: string }> }) {
  redirect(await countyAddress((await params).countyId));
}
