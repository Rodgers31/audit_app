import type { ErrorEvent, EventHint, getDefaultIntegrations } from '@sentry/nextjs';

type Runtime = 'browser' | 'node' | 'edge';
const routes = new Set(['/', '/debt', '/budget', '/counties', '/counties/compare', '/audits', '/audits/ministries']);
const dataFamilies = new Set(['audit', 'audits', 'budget', 'counties', 'debt', 'fiscal']);
const exceptionTypes = new Set(['Error', 'TypeError', 'ReferenceError', 'RangeError', 'SyntaxError', 'AxiosError', 'ChunkLoadError']);
const errorIntegrations = new Set([
  'EventFilters', 'Dedupe', 'GlobalHandlers', 'BrowserApiErrors', 'OnUncaughtException',
  'OnUnhandledRejection', 'DistDirRewriteFrames',
]);
const debugId = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

function publicRoute(input: unknown): string | undefined {
  if (typeof input !== 'string') return;
  try {
    const { pathname } = new URL(input, 'https://app.invalid');
    if (routes.has(pathname)) return pathname;
    if (/^\/counties\/[^/]+\/?$/.test(pathname)) return '/counties/[id]';
    if (/^\/audits\/county\/[^/]+\/?$/.test(pathname)) return '/audits/county/[countyId]';
    if (/^\/audits\/ministries\/[^/]+\/?$/.test(pathname)) return '/audits/ministries/[group]';
    if (/^\/audits\/ministry\/[^/]+\/?$/.test(pathname)) return '/audits/ministry/[ministryId]';
  } catch { /* An unknown route gets no route tag. */ }
}

// Keep generated Next.js code paths for symbolication. An arbitrary frame can
// be a document URL, OAuth callback, local filesystem path or browser extension.
function bundleFilename(filename: string | undefined, runtime: Runtime): string | undefined {
  if (!filename) return;
  if (runtime === 'browser') {
    // The SDK's default browser frame rewriter strips third-party origins.
    // Keep originals until this check, then drop every route directory.
    if (typeof window === 'undefined') return;
    let url: URL;
    try { url = new URL(filename); } catch { return; }
    if (url.origin !== window.location.origin || !/^https?:$/.test(url.protocol) || url.username || url.password) return;
    if (!url.pathname.startsWith('/_next/static/chunks/')) return;
    const name = url.pathname.split('/').pop()!;
    if (!/^(?:[0-9a-f]{1,8}|page|route|layout|loading|not-found|global-error|main(?:-app)?|webpack|framework|polyfills)[.-][0-9a-f]{16}\.js$/.test(name)) return;
    return 'app:///_next/static/chunks/' + name;
  }

  // Server frames may be rewritten app URLs or absolute paths to .next.
  // Only the emitted module name survives, never a worker or route path.
  const path = filename.split(/[?#]/, 1)[0];
  if (!path.startsWith('app:///_next/server/') && !/^\/(?!\/).*\/\.next\/server\//.test(path)) return;
  const name = path.split('/').pop()!;
  if (!/^(?:[0-9a-f]{1,8}|page|route|middleware|instrumentation|webpack(?:-api)?-runtime)\.js$/.test(name)) return;
  return 'app:///_next/server/' + name;
}

export function isPublicDataFamily(value: unknown): value is string {
  return typeof value === 'string' && dataFamilies.has(value);
}

export function webMonitoringOptions(runtime: Runtime) {
  const environment = process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT || process.env.NODE_ENV;
  const release = process.env.NEXT_PUBLIC_SENTRY_RELEASE;
  return {
    dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
    environment,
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
        const filename = bundleFilename(frame.filename || frame.abs_path, runtime);
        return filename ? [{ filename, lineno: frame.lineno, colno: frame.colno, in_app: frame.in_app }] : [];
      });
      const images = event.debug_meta?.images?.flatMap(image => {
        const file = image.type === 'sourcemap' && bundleFilename(image.code_file, runtime);
        return file && debugId.test(image.debug_id) ? [{ type: 'sourcemap' as const, code_file: file, debug_id: image.debug_id }] : [];
      });
      // Exception messages and SDK contexts can contain complete upstream
      // responses. Construct the wire event from the fields needed for triage.
      return {
        type: undefined, event_id: event.event_id, timestamp: event.timestamp,
        environment, release: release && /^[0-9a-f]{40}$/.test(release) ? release : undefined,
        platform: runtime === 'node' ? 'node' : 'javascript',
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
