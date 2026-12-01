/**
 * MapWithDetailPanel
 *
 * Isolates the InteractiveKenyaMap + CountyDetailsPanel pair so that ALL
 * map-driven hover and selection state stays local to this subtree.
 */
'use client';

import { CountyDetailsPanel } from '@/components/dashboard';
import MapSkeleton from '@/components/MapSkeleton';
import { County } from '@/types';
import dynamic from 'next/dynamic';
import { useCallback, useState } from 'react';

// next/dynamic with ssr:false keeps the 100KB+ map payload out of the
// server bundle and off the initial JS download. The skeleton provides
// an immediate visual and prevents layout shift during hydration.
const InteractiveKenyaMap = dynamic(() => import('@/components/InteractiveKenyaMap'), {
  ssr: false,
  loading: () => <MapSkeleton className='p-4' />,
});

interface MapWithDetailPanelProps {
  counties: County[];
}

export default function MapWithDetailPanel({ counties }: MapWithDetailPanelProps) {
  const [hoveredCounty, setHoveredCounty] = useState<County | null>(null);
  const [selectedCounty, setSelectedCounty] = useState<County | null>(null);

  const handleCountyHover = useCallback((county: County | null) => {
    setHoveredCounty(county);
  }, []);

  const activeCounty = hoveredCounty ?? selectedCounty ?? counties[0] ?? null;

  return (
    <div
      id='home-map'
      className='grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-0 items-stretch rounded-xl bg-gray-50/60 dark:bg-surface-elevated/70 border border-gray-200/40 dark:border-neutral-border/40 overflow-hidden scroll-mt-24'>
      <InteractiveKenyaMap
        counties={counties}
        onCountySelect={setSelectedCounty}
        onCountyHover={handleCountyHover}
        selectedCounty={selectedCounty}
        className='p-4'
      />
      <div className='border-t lg:border-t-0 lg:border-l border-gray-200/50 dark:border-neutral-border/50'>
        <CountyDetailsPanel
          county={activeCounty}
          className='h-full rounded-none border-0 shadow-none'
        />
      </div>
    </div>
  );
}
