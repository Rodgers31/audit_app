import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { renderAuditsDashboard } from '../../AuditsDashboard';

export const metadata: Metadata = { title: 'County audit findings' };

export default async function CountyAuditsPage({ params }: { params: Promise<{ countyId: string }> }) {
  const { countyId } = await params;
  if (!/^[1-9][0-9]{0,9}$/.test(countyId) || Number(countyId) > 2_147_483_647) {
    notFound();
  }
  return renderAuditsDashboard(Number(countyId));
}
