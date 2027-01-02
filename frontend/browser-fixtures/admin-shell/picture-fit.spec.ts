import { expect, test } from '@playwright/test';
import { session } from './service.cjs';
import { FIGURES } from '../admin-redesign/figures.cjs';
import { ROUNDS } from '../admin-redesign/long-figures.cjs';

/** What runs off the picture, or into something else on it. Empty when nothing does. */
function collisions(picture: Element): string[] {
  const all = picture.getBoundingClientRect(), unit = all.width / 360, bad: string[] = [];
  const [, inside, foot] = Array.from(picture.children);
  const fixed = Array.from(inside.querySelectorAll('[class*="bills"], [class*="squares"], [class*="_bar"]'));
  const stop = Math.min(...[...fixed, foot].map(one => one.getBoundingClientRect().top));
  const words: { text: string; box: DOMRect; spare: number; stamp: boolean }[] = [];
  const walk = document.createTreeWalker(picture, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const node = walk.currentNode, parent = node.parentElement!, range = document.createRange();
    range.selectNodeContents(node);
    const box = range.getBoundingClientRect(), text = (node.textContent ?? '').replaceAll('\u00a0', ' ');
    if (!box.width || parent.closest('svg')) continue;
    const lines = new Set(Array.from(range.getClientRects(), line => Math.round(line.top))).size;
    // A line's box is taller than its letters.
    const spare = Math.max(0, (box.height / lines - parseFloat(getComputedStyle(parent).fontSize)) / 2), stamp = !!parent.closest('[class*="stamp"]');
    if (box.right > all.right - 18 * unit || box.left < all.left + 18 * unit) bad.push(`off the side: ${text}`);
    if (inside.contains(node)) {
      if (box.bottom - spare > stop) bad.push(`into what is under it: ${text}`);
      words.push({ text, box, spare, stamp });
    }
    if (/^KES [\d.]+ [a-z]+$/.test(text) && lines > 1) bad.push(`split: ${text}`);
  }
  for (const piece of Array.from(picture.querySelectorAll('g[data-piece]'))) {
    const paper = piece.querySelector('path')!.getBoundingClientRect(), number = piece.querySelector('text')!.getBoundingClientRect();
    if (number.left < paper.left || number.right > paper.right) bad.push(`off its piece: ${piece.textContent}`);
  }
  words.forEach((a, i) => words.slice(i + 1).forEach(b => {
    const beside = a.box.right <= b.box.left || b.box.right <= a.box.left;
    const above = a.box.bottom - a.spare <= b.box.top + b.spare + 3 * unit || b.box.bottom - b.spare <= a.box.top + a.spare + 3 * unit;
    if (!a.stamp && !b.stamp && !beside && !above) bad.push(`over each other: ${a.text} / ${b.text}`);
  }));
  return bad;
}

/** Where every word and shape stands on the picture, in the picture's own units. */
function places(picture: Element): string[] {
  const all = picture.getBoundingClientRect(), unit = all.width / 360, out: string[] = [];
  const put = (name: string, box: DOMRect) => out.push(`${name}: ${[box.left - all.left, box.top - all.top, box.width, box.height].map(px => Math.round(px / unit)).join(' ')}`);
  const walk = document.createTreeWalker(picture, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const node = walk.currentNode;
    if (node.parentElement!.closest('filter, defs') || (node instanceof Element && node.matches('filter, defs'))) continue;
    if (node instanceof Element) { put(node.tagName.toLowerCase(), node.getBoundingClientRect()); continue; }
    const range = document.createRange();
    range.selectNodeContents(node);
    Array.from(range.getClientRects()).forEach((line, i) => put(`${node.textContent}, line ${i + 1}`, line));
  }
  return out;
}

const resize = (all: Element[], px: number) => all.forEach(one => { const space = one.parentElement!; space.style.width = space.style.maxWidth = `${px}px`; });

test('a picture under 130 px is the 220 px one made smaller, whatever the page says about its own words', async ({ page, context }) => {
  await context.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(session('admin'))).toString('base64url'), domain: '127.0.0.1', path: '/' }]);
  let figures: unknown[] = FIGURES.slice(0, 5);
  await page.route('**/api/v1/**', route => new URL(route.request().url()).pathname.endsWith('/post-figures')
    ? route.fulfill({ json: { figures, total: 5, page: 1, pages: 1, unread: [] }, headers: { 'Access-Control-Allow-Origin': '*' } })
    : route.fulfill({ status: 503, json: {}, headers: { 'Access-Control-Allow-Origin': '*' } }));
  const wrong: string[] = [];
  for (const set of [FIGURES.slice(0, 5), ROUNDS[6], ROUNDS[17]]) {
    figures = set;
    await page.goto('/admin/posts/pictures');
    const pictures = page.locator('main [data-style]');
    await expect(pictures).toHaveCount(5);
    await page.evaluate(() => document.fonts.ready);
    const read = async (width: number) => { await pictures.evaluateAll(resize, width); return Promise.all([0, 1, 2, 3, 4].map(i => pictures.nth(i).evaluate(places))); };
    const real = await read(220);
    // "Ideas from the site" has rules like these for the words beside its pictures.
    await page.addStyleTag({ content: '.beside b, .beside p, .beside dd, .beside span:where(:not([class*="stamp"] *)) { display: block; font-size: 19px; line-height: 1.4; margin: 7px 0; }' });
    await page.locator('main').evaluate(main => main.classList.add('beside'));
    for (const width of [72, 94, 129]) {
      const small = await read(width);
      for (let i = 0; i < 5; i += 1) {
        const box = (await pictures.nth(i).locator('..').boundingBox())!;
        if (Math.abs(box.width - width) > 0.1 || Math.abs(box.height - width) > 0.1) wrong.push(`${width} px takes ${box.width} by ${box.height}`);
        small[i].forEach((now, n) => {
          const then = real[i][n] ?? 'nothing there', [is, was] = [now, then].map(place => place.slice(place.lastIndexOf(':') + 1).trim().split(' ').map(Number));
          if (!is.every((value, k) => Math.abs(value - was[k]) <= 1)) wrong.push(`${width} px, ${(set[i] as { key: string }).key}, was ${then}, is ${now}`);
        });
      }
    }
  }
  expect(wrong).toEqual([]);
});

test('the longest names and amounts fit every style at 130, 200, 220 and 1080 px', async ({ page, context }) => {
  await context.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(session('admin'))).toString('base64url'), domain: '127.0.0.1', path: '/' }]);
  await page.setViewportSize({ width: 1280, height: 900 });
  let round = 0;
  await page.route('**/api/v1/**', route => new URL(route.request().url()).pathname.endsWith('/post-figures')
    ? route.fulfill({ json: { figures: ROUNDS[round], total: 5, page: 1, pages: 1, unread: [] }, headers: { 'Access-Control-Allow-Origin': '*' } })
    : route.fulfill({ status: 503, json: {}, headers: { 'Access-Control-Allow-Origin': '*' } }));
  const wrong: string[] = [];
  for (; round < ROUNDS.length; round += 1) {
    await page.goto('/admin/posts/pictures');
    const pictures = page.locator('main [data-style]');
    await expect(pictures).toHaveCount(5);
    await page.evaluate(() => document.fonts.ready);
    for (const width of [130, 200, 220, 1080]) {
      await pictures.evaluateAll(resize, width);
      for (let i = 0; i < 5; i += 1) wrong.push(...(await pictures.nth(i).evaluate(collisions)).map(what => `${width} px, ${ROUNDS[round][i].key}, ${what}`));
    }
  }
  expect(wrong).toEqual([]);
});
