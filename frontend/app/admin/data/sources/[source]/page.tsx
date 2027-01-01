'use client';

import { notFound, useParams } from 'next/navigation';
import { AdminPage, BeingBuilt } from '@/components/admin/kit';
import { sourceLabels } from '@/lib/admin/sourceLabels';

export default function Page() {
  const { source } = useParams<{ source: string }>();
  if (!Object.hasOwn(sourceLabels, source)) notFound();
  return <AdminPage at='/admin/data/sources/[source]' title={sourceLabels[source]}><BeingBuilt /></AdminPage>;
}
