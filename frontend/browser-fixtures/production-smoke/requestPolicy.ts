import type { Request } from '@playwright/test';

export function allowRequest(request: Pick<Request, 'method' | 'resourceType' | 'headers'>) {
  // Anonymous checks must never submit forms or send analytics writes.
  if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) return false;
  if (['image', 'font', 'media'].includes(request.resourceType())) return false;

  // Real link navigations also request React Server Components with an _rsc query.
  return request.headers()['next-router-prefetch'] !== '1';
}
