import type { ErrorEvent, EventHint, getDefaultIntegrations } from '@sentry/nextjs';

type Runtime = 'browser' | 'node' | 'edge';
const routes = new Set(['/', '/debt', '/budget', '/counties', '/counties/compare', '/audits']);
const dataFamilies = new Set(['audit', 'audits', 'budget', 'counties', 'debt', 'fiscal']);
const exceptionTypes = new Set(['Error', 'TypeError', 'ReferenceError', 'RangeError', 'SyntaxError', 'AxiosError']);
const errorIntegrations = new Set([
  'EventFilters', 'Dedupe', 'GlobalHandlers', 'BrowserApiErrors', 'OnUncaughtException',
  'OnUnhandledRejection', 'DistDirRewriteFrames', 'NextjsClientStackFrameNormalization',
]);
const debugId = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

function publicRoute(input: unknown): string | undefined {
  if (typeof input !== 'string') return;
  try {
    const { pathname } = new URL(input, 'https://app.invalid');
    if (routes.has(pathname)) return pathname;
    if (/^\/counties\/[^/]+\/?$/.test(pathname)) return '/counties/[id]';
    if (/^\/audits\/county\/[^/]+\/?$/.test(pathname)) return '/audits/county/[countyId]';
    if (/^\/audits\/ministry\/[^/]+\/?$/.test(pathname)) return '/audits/ministry/[ministryId]';
  } catch { /* An unknown route gets no route tag. */ }
}

// Keep generated Next.js code paths for symbolication. An arbitrary frame can
// be a document URL, OAuth callback, local filesystem path or browser extension.
function bundleFilename(filename?: string): string | undefined {
  const path = filename?.split(/[?#]/, 1)[0];
  const chunk = path?.match(/\/(?:_next|\.next)\/((?:static\/chunks|server)\/[\w./()[\]-]+\.js)$/);
  if (chunk && !chunk[1].includes('..')) return 'app:///_next/' + chunk[1];
}

export function isPublicDataFamily(value: unknown): value is string {
  return typeof value === 'string' && dataFamilies.has(value);
}

export function webMonitoringOptions(runtime: Runtime) {
  return {
    dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
    environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT || process.env.NODE_ENV,
    tracePropagationTargets: [],
    maxBreadcrumbs: 0,
    sendClientReports: false,
    dataCollection: {
      userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false,
      stackFrameVariables: false, frameContextLines: 0, databaseQueryData: false,
    },
    integrations: (defaults: ReturnType<typeof getDefaultIntegrations>) => defaults.filter(({ name }) => errorIntegrations.has(name)),
    beforeSendLog: () => null,
    beforeSendMetric: () => null,
    beforeSend(event: ErrorEvent, hint?: EventHint): ErrorEvent | null {
      if (hint?.attachments) hint.attachments = [];
      const error = event.exception?.values?.at(-1);
      if (!error) return null;
      const handledData = event.tags?.data_family;
      const family = isPublicDataFamily(handledData) ? handledData : undefined;
      const frames = error.stacktrace?.frames || [];
      if (error.type === 'AbortError' || error.type === 'CanceledError' ||
          /^(?:NEXT_REDIRECT|NEXT_NOT_FOUND|NEXT_HTTP_ERROR_FALLBACK|ResizeObserver loop|Script error\.?$)/.test(error.value || '')) return null;
      if (runtime === 'browser' && /^(?:chrome|moz|safari-web)-extension:/.test(frames.at(-1)?.filename || '')) return null;

      const route = publicRoute(event.request?.url) || publicRoute(event.contexts?.nextjs?.router_path)
        || (runtime === 'browser' && typeof window !== 'undefined' ? publicRoute(window.location.pathname) : undefined);
      const status = event.tags?.http_status;
      const tags: ErrorEvent['tags'] = { runtime };
      if (route) tags.route = route;
      if (family) tags.data_family = family;
      if (family && typeof status === 'number' && Number.isInteger(status) && status >= 500 && status < 600) tags.http_status = status;

      const safeFrames = frames.flatMap(frame => {
        const filename = bundleFilename(frame.filename || frame.abs_path);
        return filename ? [{ filename, lineno: frame.lineno, colno: frame.colno, in_app: frame.in_app }] : [];
      });
      const images = event.debug_meta?.images?.flatMap(image => {
        const file = image.type === 'sourcemap' && bundleFilename(image.code_file);
        return file && debugId.test(image.debug_id) ? [{ type: 'sourcemap' as const, code_file: file, debug_id: image.debug_id }] : [];
      });
      // Exception messages and SDK contexts can contain complete upstream
      // responses. Construct the wire event from the fields needed for triage.
      return {
        type: undefined, event_id: event.event_id, timestamp: event.timestamp,
        environment: event.environment, release: event.release, platform: event.platform,
        level: 'error', tags,
        ...(family ? { fingerprint: ['public-data', family, String(tags.http_status || 'read')] } : {}),
        exception: { values: [{
          type: exceptionTypes.has(error.type || '') ? error.type : 'Error',
          value: family ? 'Public ' + family + ' data request failed' : 'Application error',
          mechanism: { type: 'generic', handled: error.mechanism?.handled ?? true },
          stacktrace: { frames: safeFrames },
        }] },
        ...(images?.length ? { debug_meta: { images } } : {}),
      };
    },
  };
}
