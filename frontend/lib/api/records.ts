import { apiClient } from './axios';
import { buildUrlWithParams } from './endpoints';
import { apiGet } from './request';
import type { Shape } from './shape';

/** One read of a records route: the app's own client, retries and time limit, then the shape check. */
export async function readRecord<T>(
  path: string, shape: Shape<T>, params?: Record<string, string | number | undefined>, signal?: AbortSignal
): Promise<T> {
  const response = await apiGet<unknown>(apiClient, buildUrlWithParams(path, params), signal);
  return shape(response.data, path);
}

/** The budget routes write a year as "2025-26" and readers see "2025/26". Either is accepted. */
export const yearInAddress = (year: string) => year.replace('/', '-');
