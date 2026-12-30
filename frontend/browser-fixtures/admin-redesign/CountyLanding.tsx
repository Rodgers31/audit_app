'use client';
import { useParams } from 'next/navigation';
import CountyPageClient from '@/app/counties/[id]/CountyPageClient';
import { WatchlistProvider } from '@/lib/auth/WatchlistProvider';
import { countyIdOf } from '@/lib/counties/figures';
import { LangProvider } from '@/lib/i18n/LangProvider';
export default function CountyLanding() {
 const id=countyIdOf(useParams<{id:string}>().id) ?? 'nairobi';
 return <LangProvider><WatchlistProvider><CountyPageClient id={id} /></WatchlistProvider></LangProvider>;
}
