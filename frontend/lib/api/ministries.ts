import { apiClient } from './axios';
import { buildUrlWithParams } from './endpoints';
import { apiGet } from './request';

export interface PublicMinistry {
  id: number;
  canonical_name: string;
  type: 'ministry';
  country: 'Kenya';
}

function isPublicMinistry(value: unknown): value is PublicMinistry {
  if (typeof value !== 'object' || value === null) return false;
  const entity = value as Partial<PublicMinistry>;
  return entity.type === 'ministry' && entity.country === 'Kenya'
    && typeof entity.id === 'number' && Number.isInteger(entity.id)
    && entity.id > 0 && entity.id <= 2_147_483_647
    && typeof entity.canonical_name === 'string' && entity.canonical_name.trim().length > 0;
}

export async function searchPublicMinistries(query: string, signal?: AbortSignal): Promise<PublicMinistry[]> {
  const url = buildUrlWithParams('/entities', { country: 'KEN', entity_type: 'ministry', search: query, limit: 5 });
  const { data } = await apiGet<unknown>(apiClient, url, signal);
  if (!Array.isArray(data) || !data.every(isPublicMinistry)) throw new Error('Invalid public ministry search response');
  return data;
}

/** The name behind an id in an old address. Null when the id is another kind of place. */
export async function getPlaceName(kind: 'ministry' | 'county', id: number, signal?: AbortSignal): Promise<string | null> {
  const url = buildUrlWithParams(`/entities/${id}`, { view: 'identity' });
  const { data } = await apiGet<{ entity?: Partial<Record<keyof PublicMinistry, unknown>> }>(apiClient, url, signal);
  const entity = data?.entity;
  return entity?.type === kind && entity.country === 'Kenya' && entity.id === id && typeof entity.canonical_name === 'string'
    ? entity.canonical_name : null;
}
