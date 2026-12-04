'use client';

import { useQuery } from '@tanstack/react-query';
import { correctionsRequest } from '@/lib/api/corrections';
import { useCorrectionsTransport } from './CorrectionsAvailability';
import { correctionFindingId, readPublicCorrections } from '@/lib/corrections/contracts';
import PublishedCorrections from './PublishedCorrections';

export default function FindingReply({ findingId }: { findingId: number }) {
  const id = correctionFindingId(findingId);
  const transport = useCorrectionsTransport();
  const { data } = useQuery({
    queryKey: ['corrections', 'finding-replies', transport, id],
    enabled: transport !== null && id !== null,
    retry: false,
    queryFn: async ({ signal }) => {
      if (!transport) throw new Error('Finding replies unavailable.');
      const response = await correctionsRequest(transport, 'findings/' + id + '/replies', { signal });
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
