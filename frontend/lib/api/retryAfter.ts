import { AxiosHeaders, type AxiosError } from 'axios';

/** Numeric retry advice distinguishes admission pressure from unpublished data. */
export function capacityRetryAfterMs(error: AxiosError): number | undefined {
  if (error.response?.status !== 503) return undefined;
  const headers = error.response.headers;
  let header: unknown;
  if (headers instanceof AxiosHeaders) {
    header = headers.get('Retry-After');
  } else {
    const matches = Object.entries(headers).filter(([name]) => name.toLowerCase() === 'retry-after');
    if (matches.length !== 1) return undefined;
    header = matches[0][1];
  }
  if (typeof header !== 'string' || /[\r\n]/.test(header)
      || !/^[ \t]*[0-9]{1,3}[ \t]*$/.test(header)) return undefined;
  return Number(header) * 1000;
}
