import { expect, test } from '@playwright/test';
import { readFileSync } from 'fs';
import { createRequire } from 'module';
import { dirname, join, resolve } from 'path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

// The page of shared parts is off in a production build. So this draws the real
// parts with the real stylesheet on an empty page, and measures the words.
const kit = resolve(__dirname, '../components/kit');
const css = readFileSync(join(kit, 'kit.module.css'), 'utf8');

function load(file: string): Record<string, any> {
  const code = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
    fileName: file,
  }).outputText;
  const fromHere = createRequire(file);
  const own = (name: string) => {
    if (name.endsWith('.css')) return { __esModule: true, default: new Proxy({}, { get: (_, key) => String(key) }) };
    // The words come from the reader's language, which needs the whole app. English is enough here.
    if (name === './useKitWords') return { useKitWords: () => (word: string) => load(join(kit, 'words.ts')).KIT_WORDS[word].en };
    if (name.startsWith('@/')) return load(join(kit, '../..', `${name.slice(2)}.ts`));
    return name.startsWith('.') ? load(join(dirname(file), `${name}.ts`)) : fromHere(name);
  };
  const loaded = { exports: {} as Record<string, any> };
  new Function('require', 'module', 'exports', code)(own, loaded, loaded.exports);
  return loaded.exports;
}

const { Blocks, TornNote, NoteStacks, BillsBesideBudget } = load(join(kit, 'pictures.tsx'));
const pieces = [
  { share: 48, text: '48', lines: ['salaries and', 'running costs'], tone: 'green' }, { share: 30, text: '30', lines: ['debt'], tone: 'red' },
  { share: 14, text: '14', tone: 'greenMid' }, { share: 8, text: '8', tone: 'greenPale' },
];
const pictures = {
  TornNote: [
    createElement(TornNote, { label: 'wide', pieces, wide: { width: 1150, height: 130 }, big: 52 }),
    createElement(TornNote, { label: 'ordinary', pieces }),
    createElement(TornNote, { label: 'small', pieces, wide: { width: 262, height: 96 } }),
  ],
  NoteStacks: [createElement(NoteStacks, {
    label: 'debt', each: 500e9,
    data: Array.from({ length: 13 }, (_, i) => ({ year: String(2014 + i), value: (2.4 + i * 0.93) * 1e12, text: `${(2.4 + i * 0.93).toFixed(1)}T`, strong: i === 12 })),
  })],
  BillsBesideBudget: [createElement(BillsBesideBudget, {
    label: 'bills',
    bills: { text: 'KES 86.8B', caption: 'unpaid bills', billions: 86.8, ages: [
      { label: 'over three years old', billions: 60, text: '60.0B', age: 3 }, { label: 'one to three years', billions: 16, text: '16.0B', age: 1 },
      { label: 'no date given', billions: 10.8, text: '10.8B', age: null }] },
    budget: { text: 'KES 44.6B', caption: 'a year’s budget', billions: 44.6 },
  })],
};

for (const [name, parts] of Object.entries(pictures)) {
  test(`words drawn in ${name} are never under 13px`, async ({ page }) => {
    // Each picture once across the page, once in half of it and once in a narrow column.
    const body = [100, 48, 30].map(width => `<div style="width:${width}%">${parts.map(part => renderToStaticMarkup(part)).join('')}</div>`).join('');
    await page.setContent(`<!DOCTYPE html><style>body{margin:0;padding:0 32px}${css}</style>${body}`);
    for (const width of [320, 390, 768, 1024, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const drawn = await page.locator('[role="img"]').evaluateAll(all => all.map(picture => {
        const shown = Array.from(picture.querySelectorAll('svg')).filter(svg => svg.getClientRects().length > 0);
        const words = shown.flatMap(svg => Array.from(svg.querySelectorAll('text'))).map(text => {
          const matrix = text.getScreenCTM()!;
          return { text: text.textContent, size: Math.round(parseFloat(getComputedStyle(text).fontSize) * Math.hypot(matrix.a, matrix.b) * 10) / 10 };
        });
        return { drawings: shown.length, small: words.filter(word => word.size < 13), words: words.length };
      }));
      expect(drawn.map(({ drawings, small }) => ({ drawings, small })), `${name} at ${width}`)
        .toEqual(drawn.map(() => ({ drawings: 1, small: [] })));
      for (const { words } of drawn.slice(0, parts.length)) expect(words, `${name} at ${width} has words`).toBeGreaterThan(0);
    }
  });
}

test('the waves in Blocks stop at the edge of each block', async ({ page }) => {
  const blocks = createElement(Blocks, { label: 'Who Kenya owes', groups: [
    { name: 'At home', text: '6.95T', tone: 'teal', items: [{ name: 'Banks', value: 3, text: '3.0T' }, { name: 'Others', value: 3.95, text: '3.95T' }] },
  ] });
  await page.setContent(`<!DOCTYPE html><style>body{margin:0;padding:0 32px}${css}</style>${renderToStaticMarkup(blocks)}`);
  const inner = await page.locator('svg svg').evaluateAll(all => all.map(svg => getComputedStyle(svg).overflow));
  expect(inner.length).toBeGreaterThan(0);
  expect(new Set(inner)).toEqual(new Set(['hidden']));
});

const CountyMap = load(join(kit, 'CountyMap.tsx')).default;
const { COUNTY_SHAPES } = load(join(kit, 'countyShapes.ts'));
const mapCss = readFileSync(join(kit, 'CountyMap.module.css'), 'utf8');
const drawMap = (more = {}) => renderToStaticMarkup(createElement(CountyMap, {
  label: 'Verdicts', counties: [], legend: [{ tone: 'red', label: 'Accounts are wrong', value: '2' }], onChoose: () => undefined, ...more,
}));
const mapPage = (body: string) => `<!DOCTYPE html><style>body{margin:0;padding:0 32px;font-family:Arial,sans-serif}${mapCss}</style>${body}`;

test('names on the county map are never under 13px, never on top of each other, and never cut off', async ({ page }) => {
  await page.setContent(mapPage([{}, { maxWidth: 405 }, { region: 'western' }, { region: 'nairobi' }].map(drawMap).join('')));
  for (const width of [320, 390, 768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const maps = await page.locator('.map').evaluateAll(all => all.map(map => {
      const names = Array.from(map.querySelectorAll<HTMLElement>('.names > span')).filter(name => name.getClientRects().length > 0).map(name => ({ name: name.textContent, box: name.getBoundingClientRect(), size: parseFloat(getComputedStyle(name).fontSize) }));
      const edge = map.getBoundingClientRect();
      return {
        count: names.length, small: names.filter(({ size }) => size < 13).map(({ name }) => name),
        outside: names.filter(({ box }) => box.left < edge.left - 1 || box.right > edge.right + 1).map(({ name }) => name),
        onTop: names.flatMap(({ name, box }, i) => names.slice(i + 1).filter(other => Math.min(box.right, other.box.right) - Math.max(box.left, other.box.left) > 1
          && Math.min(box.bottom, other.box.bottom) - Math.max(box.top, other.box.top) > 1).map(other => `${name} and ${other.name}`)),
      };
    }));
    expect(maps.map(({ small, outside, onTop }) => ({ small, outside, onTop })), `at ${width}`).toEqual(maps.map(() => ({ small: [], outside: [], onTop: [] })));
    // Home and Counties each show all 19 names on their drawing, and the 6 around the edge.
    if (width >= 768) expect(maps.slice(0, 2).map(({ count }) => count), `names at ${width}`).toEqual([25, 25]);
    // On a phone the whole country has no names, as drawn. A region still has them.
    expect(maps[0].count > 20, `names at ${width}`).toBe(width > 700);
    expect(maps[2].count, `names in a region at ${width}`).toBeGreaterThan(1);
  }
});

test('every county can be tapped at 390 wide', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.setContent(mapPage(drawMap()));
  const hard = await page.evaluate(shapes => {
    const svg = document.querySelector('svg')!;
    const at = svg.getScreenCTM()!;
    return shapes.map(({ id, middle }: { id: string; middle: [number, number] }) => {
      const [x, y] = [middle[0] * at.a + at.e, middle[1] * at.d + at.f];
      const owns = (dx: number, dy: number) => {
        const hit = document.elementFromPoint(x + dx, y + dy)?.closest('[data-county],[data-spot]');
        return (hit?.getAttribute('data-spot') ?? hit?.getAttribute('data-county')) === id;
      };
      let size = 0;
      for (let dx = -30; dx <= 30; dx += 1) for (let dy = -30; dy <= 30; dy += 1) if (owns(dx, dy)) size += 1;
      return { id, middle: owns(0, 0), size };
    }).filter(({ middle, size }: { middle: boolean; size: number }) => !middle || size < 100);
  }, COUNTY_SHAPES);
  expect(hard).toEqual([]);
});
