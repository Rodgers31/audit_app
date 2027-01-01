'use client';

import { notFound, useParams } from 'next/navigation';
import { AdminPage, BeingBuilt } from '@/components/admin/kit';
import { sourceLabels } from '@/lib/admin/sourceLabels';

/** "Run county budgets now": only a name that starts with a common word loses its capital. */
const inTitle = (name: string) => /^[A-Z][a-z]/.test(name) ? name[0].toLowerCase() + name.slice(1) : name;

export default function Page() {
  const { source } = useParams<{ source: string }>();
  if (!Object.hasOwn(sourceLabels, source)) notFound();
  const name = sourceLabels[source];
  return (
    <AdminPage at='/admin/data/run/[source]' title={`Run ${inTitle(name)} now`}
      crumbs={[{ label: 'Data', href: '/admin/data' }, { label: name, href: `/admin/data/sources/${source}` }]}>
      {/* Today's run page at /admin/etl runs six other sources, so it can't stand under this title. */}
      <BeingBuilt />
    </AdminPage>
  );
}
