import { evidenceUrl } from '@/lib/evidence/qualification';

export type PopulationEvidence = {
  publisher: string;
  title: string;
  url: string;
  year: number;
  basis: string;
  unit: string;
  dataset: string;
  release: string;
  sha256: string;
  locator: string;
  page?: number | null;
};

export function countyCensusEvidence(source?: PopulationEvidence | null, year?: number | null) {
  if (!source || source.year !== year || source.year !== 2019 || source.dataset !== 'knbs_census_2019' ||
      source.basis !== 'de_facto_count_at_2019_census_reference_night' || source.unit !== 'persons' ||
      source.publisher !== 'Kenya National Bureau of Statistics' || source.page !== 17 ||
      source.sha256 !== '740093a7e0d3a2f34bc85bebfe343c3b45e6b8401a394470f191d281b280ae4e') return null;
  const url = evidenceUrl(source.url);
  if (!url || new URL(url).hostname !== 'www.knbs.or.ke' || !url.endsWith('#page=17')) return null;
  return { ...source, url };
}

export function nationalPopulationEvidence(source?: PopulationEvidence | null, year?: number | null) {
  if (!source || source.year !== year || !Number.isInteger(year) || source.unit !== 'persons' ||
      source.dataset !== 'SP.POP.TOTL' || source.basis !== 'annual_population_estimate' ||
      !/^[0-9a-f]{64}$/.test(source.sha256) || !/^\d{4}-\d{2}-\d{2}$/.test(source.release) ||
      source.publisher !== 'World Bank' || source.url !== 'https://data.worldbank.org/indicator/SP.POP.TOTL?locations=KE') return null;
  return source;
}
