// The path has no application route or backend rewrite. A loopback browser
// fixture intercepts it. Production cannot enable this draft transport.
export async function correctionsFixtureRequest(path: string, init: RequestInit = {}) {
  if (process.env.NODE_ENV !== 'development' || window.location.hostname !== '127.0.0.1') {
    throw new Error('Corrections fixture unavailable');
  }
  return fetch('/__corrections_fixture/' + path, {
    ...init,
    cache: 'no-store',
    redirect: 'error',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  });
}
