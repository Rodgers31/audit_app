'use client';

import MissingPage from '@/components/layout/MissingPage';
import { useParams } from 'next/navigation';

export default function CountyNotFound() {
  const params = useParams<{ id: string }>();
  return <MissingPage countyId={params?.id} />;
}
