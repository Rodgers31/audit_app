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
