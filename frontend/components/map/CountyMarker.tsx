/**
 * CountyMarker – static dot at the previewed county's coordinates.
 */
'use client';

import { County } from '@/types';
import { Marker } from 'react-simple-maps';

interface CountyMarkerProps {
  county: County;
}

export default function CountyMarker({ county }: CountyMarkerProps) {
  if (!county?.coordinates) return null;

  return (
    <Marker coordinates={county.coordinates}>
      <circle r={4} fill='#1B3A2A' stroke='#fff' strokeWidth={1.5} aria-hidden='true' />
    </Marker>
  );
}
