import { useQuery } from '@tanstack/react-query';
import { getCivicFigures } from '@/lib/api/civic';

export function useCivicFigures(enabled = true) {
  return useQuery({
    queryKey: ['civic-figures'],
    queryFn: ({ signal }) => getCivicFigures(signal),
    enabled,
    staleTime: 60 * 60 * 1000,
  });
}
