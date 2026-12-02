'use client';

import { useQuery } from '@tanstack/react-query';
import { correctionsRequest, correctionsUiEnabled } from '@/lib/api/corrections';
import { correctionFindingId, readPublicCorrections } from '@/lib/corrections/contracts';
import PublishedCorrections from './PublishedCorrections';

export default function FindingReply({ findingId }: { findingId: number }) {
  const id = correctionFindingId(findingId);
  const { data } = useQuery({
    queryKey: ['corrections', 'finding-replies', id],
    enabled: correctionsUiEnabled && id !== null,
    retry: false,
    queryFn: async ({ signal }) => {
      const response = await correctionsRequest('live', 'findings/' + id + '/replies', { signal });
      if (!response.ok) throw new Error('Finding replies unavailable.');
      const entries = readPublicCorrections(await response.json());
      if (!entries?.every(entry => entry.kind === 'reply' && entry.findingId === id)) {
        throw new Error('Invalid finding replies.');
      }
      return entries;
    },
  });
  return data?.length ? <PublishedCorrections entries={data} embedded /> : null;
}
