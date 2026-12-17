import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const designs = JSON.parse(readFileSync(join(__dirname, 'fixtures/designs.json'), 'utf8'));

export async function importDesign(page: Page, text: string) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Tools' }).click();
  await page.getByRole('link', { name: 'Import / Export' }).click();
  await page.locator('#importExportArea').fill(text);
  await page.locator('#importBtn').click();
}

// Opens a design from fixtures/designs.json the way a person would, through Import / Export
export const openDesign = (page: Page, name: string) => importDesign(page, JSON.stringify(designs[name]));
