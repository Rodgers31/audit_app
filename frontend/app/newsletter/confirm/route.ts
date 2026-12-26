// Standalone document: the link secret never enters the client router, analytics or auth SDK.
import { getApiBase } from '@/lib/api/base';
import { consentFixtureOrigin, publicNewsletterApi } from '@/lib/auth/consent';
import { confirmation } from '@/lib/i18n/messages/consent';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const dynamic = 'force-dynamic';

// Embed the two existing fonts: even a signed-in visit needs no subresource requests.
const bodyFont = readFileSync(join(process.cwd(), 'app/fonts/public-sans-400-700.woff2')).toString('base64');
const displayFont = readFileSync(join(process.cwd(), 'app/fonts/barlow-condensed-600.woff2')).toString('base64');
const style = `
@font-face{font-family:Public Sans;src:url("data:font/woff2;base64,${bodyFont}") format("woff2");font-weight:400 700}
@font-face{font-family:Barlow Condensed;src:url("data:font/woff2;base64,${displayFont}") format("woff2");font-weight:600}
:root{color-scheme:light;--bg:#f3eee4;--card:#fbfaf6;--ink:#101b14;--line:#a2afa5}
:root.dark{color-scheme:dark;--bg:#101b14;--card:#18251d;--ink:#fbfaf6;--line:#71867a}
*{box-sizing:border-box}
body{margin:0;padding:clamp(1rem,6vw,5rem) 1rem;background:var(--bg);color:var(--ink);font:1rem/1.5 'Public Sans',system-ui,sans-serif}
main{max-width:34rem;margin:auto;padding:clamp(1rem,4vw,2rem);border:1px solid var(--line);border-radius:4px;background:var(--card)}
h1{margin:0;font:600 2rem/1.12 'Barlow Condensed',sans-serif}
button,a{min-height:44px;font:inherit}
button{border:0;border-radius:4px;padding:0 1rem;background:#174a34;color:white;font-weight:600}
a{display:inline-flex;align-items:center;color:inherit;text-underline-offset:3px}
:focus-visible{outline:3px solid currentColor;outline-offset:3px}
button:focus-visible{outline-color:var(--ink)}
`;

function digest(value: string) {
  return `'sha256-${createHash('sha256').update(value).digest('base64')}'`;
}

async function confirmationEndpoint() {
  try {
    const version = process.env.NEXT_PUBLIC_API_VERSION || 'v1';
    const response = await fetch(`${getApiBase()}/api/${version}/newsletter/consent-notice`, {
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(3000),
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error('Unavailable');
    const result = await response.json();
    if (result?.active === false) return null;
    if (result?.active === true) return publicNewsletterApi() + '/confirm';
    throw new Error('Invalid offer');
  } catch {
    return undefined;
  }
}

export async function GET(request: Request) {
  const page = new URL(request.url);
  const fixture = consentFixtureOrigin(page.protocol + '//' + request.headers.get('host'));
  const endpoint = fixture ? fixture + '/consent-draft/confirm' : await confirmationEndpoint();
  const unavailable = endpoint === undefined ? 'failed' : 'unavailable';
  const script = `(() => {
    let token, revision = 0;
    const fixture = ${JSON.stringify(Boolean(fixture))};
    const endpoint = ${JSON.stringify(endpoint ?? null).replace(/</g, '\\u003c')};
    const enabled = endpoint && (!fixture || (location.protocol === 'http:' && location.hostname === '127.0.0.1'));
    const words = ${JSON.stringify(confirmation).replace(/</g, '\\u003c')};
    let language = 'en', theme;
    try {
      const choice = localStorage.getItem('auditgava-lang');
      if (choice === 'sw' || choice === 'plain') language = choice;
      theme = localStorage.getItem('theme');
    } catch {}
    const text = key => words[key][language];
    document.documentElement.lang = language === 'sw' ? 'sw' : 'en';
    document.documentElement.classList.toggle('dark', theme === 'dark' ||
      (theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches));
    document.title = text('title') + ' | AuditGava';
    document.querySelector('h1').textContent = text('title');
    const message = document.querySelector('[role=status]');
    const button = document.querySelector('button');
    const back = document.querySelector('a');
    back.textContent = text('back');
    function readLink() {
      revision++;
      token = enabled && !location.search && /^#confirm=([A-Za-z0-9_-]{43})$/.exec(location.hash)?.[1];
      history.replaceState(null, '', location.pathname);
      message.textContent = text(enabled ? (token ? (fixture ? 'fixturePrompt' : 'prompt') : 'invalid') : '${unavailable}');
      button.hidden = !token;
      button.disabled = false;
      button.textContent = text('confirm');
    }
    readLink();
    addEventListener('hashchange', readLink);
    button.onclick = async () => {
      if (button.disabled || !token) return;
      const submitted = revision;
      button.disabled = true;
      message.textContent = text('sending');
      try {
        const response = await fetch(endpoint, {
          method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', cache: 'no-store',
          headers: {'Content-Type': 'application/json'}, body: JSON.stringify({token})
        });
        if (submitted !== revision) return;
        if (response.status === 403 || response.status === 410) {
          message.textContent = text('invalid');
        } else {
          if (!response.ok) throw Error();
          const receipt = await response.json();
          if (submitted !== revision) return;
          if (receipt.purpose !== 'newsletter-confirm' ||
            (receipt.status !== 'confirmed' && receipt.status !== 'already_confirmed')) throw Error();
          message.textContent = text(fixture ?
            (receipt.status === 'confirmed' ? 'fixtureConfirmed' : 'fixtureAlreadyConfirmed') : receipt.status);
        }
        token = undefined;
        button.hidden = true;
        back.focus();
      } catch {
        if (submitted !== revision) return;
        message.textContent = text('failed');
        button.disabled = false;
        button.focus();
      }
    };
  })();`;

  const fallback = endpoint ? confirmation.invalid.en : confirmation[unavailable].en;
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${confirmation.title.en} | AuditGava</title><style>${style}</style></head>
<body><main><h1>${confirmation.title.en}</h1><p role="status">${fallback}</p><button hidden type="button"></button>
<div><a href="/#newsletter" rel="noreferrer">${confirmation.back.en}</a></div></main><script>${script}</script></body></html>`, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'private, no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Robots-Tag': 'noindex, nofollow',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': `default-src 'none'; script-src ${digest(script)}; style-src ${digest(style)}; font-src data:; connect-src ${endpoint ? new URL(endpoint).origin : "'none'"}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    },
  });
}
