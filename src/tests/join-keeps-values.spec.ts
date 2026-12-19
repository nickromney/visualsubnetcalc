import { test, expect, type Page } from '@playwright/test';

const GREEN = 'Colour: Green';
const BLUE = 'Colour: Blue';
const swatches: Record<string, string> = { [GREEN]: '#palette_picker_4', [BLUE]: '#palette_picker_6' };

const rowFor = (page: Page, cidr: string) => page.locator(`#calcbody tr[aria-label="${cidr}"]`);
const split = (page: Page, cidr: string) => page.locator(`td.split[data-subnet="${cidr}"]`).click();
const join = (page: Page, cidr: string) => page.locator(`td.join[data-subnet="${cidr}"]`).click();

async function fillRow(page: Page, cidr: string, { color, note }: { color?: string; note?: string }) {
  const row = rowFor(page, cidr);
  if (note) {
    await row.locator('.note input').fill(note);
    await row.locator('.note input').blur();
  }
  if (color) {
    await page.locator('#colors_word_open').click();
    await page.locator(swatches[color]).click();
    await row.locator('.row_hosts').click();
    await page.locator('#colors_word_close').click();
  }
}

async function expectRow(page: Page, cidr: string, { color, note = '' }: { color?: string; note?: string }) {
  const row = rowFor(page, cidr);
  if (color) {
    await expect(row).toHaveAttribute('title', color);
  } else {
    await expect(row).not.toHaveAttribute('title');
  }
  await expect(row.locator('.note input')).toHaveValue(note);
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.locator('#theme_light').click();
  await split(page, '10.0.0.0/16');
});

const cases = [
  { name: 'neither half set', first: {}, second: {}, joined: {} },
  { name: 'only the first half', first: { color: GREEN, note: 'web' }, second: {}, joined: { color: GREEN, note: 'web' } },
  { name: 'only the second half', first: {}, second: { color: GREEN, note: 'web' }, joined: { color: GREEN, note: 'web' } },
  {
    name: 'both halves the same',
    first: { color: GREEN, note: 'web' },
    second: { color: GREEN, note: 'web' },
    joined: { color: GREEN, note: 'web' },
  },
  { name: 'halves that differ', first: { color: GREEN, note: 'web' }, second: { color: BLUE, note: 'db' }, joined: {} },
  {
    name: 'same colour, different notes',
    first: { color: GREEN, note: 'web' },
    second: { color: GREEN, note: 'db' },
    joined: { color: GREEN },
  },
  { name: 'colour on one half, note on the other', first: { color: GREEN }, second: { note: 'db' }, joined: { color: GREEN, note: 'db' } },
];

for (const { name, first, second, joined } of cases) {
  test(`Join: ${name}`, async ({ page }) => {
    await fillRow(page, '10.0.0.0/17', first);
    await fillRow(page, '10.0.128.0/17', second);
    await join(page, '10.0.0.0/16');
    await expectRow(page, '10.0.0.0/16', joined);
  });
}

test('Join across several levels keeps the only colour and note', async ({ page }) => {
  await split(page, '10.0.128.0/17');
  await split(page, '10.0.192.0/18');
  await fillRow(page, '10.0.224.0/19', { color: GREEN, note: 'deep' });
  await join(page, '10.0.0.0/16');
  await expectRow(page, '10.0.0.0/16', { color: GREEN, note: 'deep' });
});

test('Join across several levels drops colours that differ', async ({ page }) => {
  await split(page, '10.0.128.0/17');
  await fillRow(page, '10.0.0.0/17', { color: BLUE });
  await fillRow(page, '10.0.192.0/18', { color: GREEN });
  // The blank /18 does not count, the blue /17 does
  await join(page, '10.0.128.0/17');
  await expectRow(page, '10.0.128.0/17', { color: GREEN });
  await join(page, '10.0.0.0/16');
  await expectRow(page, '10.0.0.0/16', {});
});

test('A joined colour survives splitting again, and Back undoes the join', async ({ page }) => {
  await fillRow(page, '10.0.0.0/17', { color: GREEN });
  await join(page, '10.0.0.0/16');
  await expectRow(page, '10.0.0.0/16', { color: GREEN });
  await page.goBack();
  await expectRow(page, '10.0.0.0/17', { color: GREEN });
  await expectRow(page, '10.0.128.0/17', {});
  await join(page, '10.0.0.0/16');
  await split(page, '10.0.0.0/16');
  await expectRow(page, '10.0.0.0/17', { color: GREEN });
  await expectRow(page, '10.0.128.0/17', { color: GREEN });
});

test('A note typed just before joining is kept', async ({ page }) => {
  await rowFor(page, '10.0.0.0/17').locator('.note input').pressSequentially('quick');
  await join(page, '10.0.0.0/16');
  await expectRow(page, '10.0.0.0/16', { note: 'quick' });
  // The delayed save of the old row must not disturb the joined one
  await page.waitForTimeout(2500);
  await expectRow(page, '10.0.0.0/16', { note: 'quick' });
});
