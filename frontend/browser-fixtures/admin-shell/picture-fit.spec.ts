import { expect, test } from '@playwright/test';
import { session } from './service.cjs';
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

test('the longest names and amounts fit every style at 130, 200 and 1080 px', async ({ page, context }) => {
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
    for (const width of [130, 200, 1080]) {
      await pictures.evaluateAll((all, px) => all.forEach(one => { const space = one.parentElement!; space.style.width = space.style.maxWidth = `${px}px`; }), width);
      for (let i = 0; i < 5; i += 1) wrong.push(...(await pictures.nth(i).evaluate(collisions)).map(what => `${width} px, ${ROUNDS[round][i].key}, ${what}`));
    }
  }
  expect(wrong).toEqual([]);
});
