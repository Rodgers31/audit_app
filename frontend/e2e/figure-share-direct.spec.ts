import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';
import type { FigureQualification } from '@/lib/evidence/qualification';

async function downloadPng(page: Page, dialog: Locator, keyboard: boolean, file: string) {
  const prepare = dialog.getByRole('button', { name: 'Prepare image' });
  if (keyboard) await prepare.press('Enter');
  else await prepare.tap();
  const save = dialog.getByRole('link', { name: 'Download image' });
  await expect(save).toBeVisible();
  const pending = page.waitForEvent('download');
  if (keyboard) await save.press('Enter');
  else await save.tap();
  const download = await pending;
  expect(download.suggestedFilename()).toBe('auditgava-figure.png');
  await download.saveAs(file);
  const image = await readFile(file);
  expect(image.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  expect(image.readUInt32BE(16)).toBe(1080);
  expect(image.readUInt32BE(20)).toBeGreaterThan(400);
}

test.describe('Share public figures without leaving the page', () => {
  test.use({ hasTouch: true, reducedMotion: 'reduce' });

});
