import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test("What's New and the 404 page link to this fork", async ({ page }) => {
  await expect(page.locator('#whats_new a')).toHaveAttribute(
    'href',
    'https://github.com/nickromney/visualsubnetcalc/blob/main/CHANGELOG.md',
  );
  await page.goto('/404.html');
  await expect(page.locator('a[href*="nickromney/visualsubnetcalc"]')).toHaveCount(2);
  await expect(page.locator('a[href*="ckabalan"]')).toHaveCount(0);
});

test('Swatches and coloured rows say which colour they are, in both themes', async ({ page }) => {
  await page.locator('#theme_light').click();
  await page.getByText('Change Colours »').click();
  const swatches = page.locator('[id^="palette_picker_"]');
  const titles = () => swatches.evaluateAll(all => all.map(el => (el as HTMLElement).title));
  await expect.poll(titles).toEqual(['Red', 'Orange', 'Yellow', 'Green', 'Cyan', 'Blue', 'Purple', 'Pink', 'Light grey', 'White']);

  const row = page.locator('#calcbody tr').first();
  await expect(row).not.toHaveAttribute('title');
  await swatches.nth(1).click();
  await row.locator('.row_range').click();
  await expect(row).toHaveAttribute('title', 'Colour: Orange');

  // Splitting redraws the table, and both halves keep the colour
  await row.locator('td.split').click();
  await expect(page.locator('#calcbody tr[title="Colour: Orange"]')).toHaveCount(2);

  await page.locator('#theme_dark').click();
  await expect
    .poll(titles)
    .toEqual(['Dark red', 'Brown', 'Gold', 'Dark green', 'Teal', 'Dark blue', 'Dark purple', 'Magenta', 'Dark grey', 'Grey']);

  await page.locator('#reset_colors').click();
  await expect(page.locator('#calcbody tr[title]')).toHaveCount(0);
});

test('Reset lines up with the swatches', async ({ page }) => {
  await page.getByText('Change Colours »').click();
  const swatch = await page.locator('#palette_picker_10').boundingBox();
  const reset = await page.locator('#reset_colors').boundingBox();
  expect(reset!.y).toBeCloseTo(swatch!.y, 0);
  expect(reset!.height).toBeCloseTo(swatch!.height, 0);
});

test('Clicking a swatch colours the row that was clicked', async ({ page }) => {
  await page.locator('#theme_light').click();
  await page.locator('td.split').first().click();
  const rows = page.locator('#calcbody tr');
  await rows.nth(0).locator('.row_range').click();
  await page.getByText('Change Colours »').click();
  await expect(rows.nth(0)).toHaveCSS('outline-style', 'solid');
  await expect(page.locator('#colour_hint')).toContainText('Pick a colour for 10.0.0.0/17');

  await page.locator('#palette_picker_4').click();
  await expect(rows.nth(0)).toHaveAttribute('title', 'Colour: Green');
  await expect(page.locator('#palette_picker_4')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#colour_hint')).toContainText('10.0.0.0/17 is now Green.');

  // Still the same row, so it changes again
  await page.locator('#palette_picker_6').click();
  await expect(rows.nth(0)).toHaveAttribute('title', 'Colour: Blue');
  await expect(page.locator('#color_palette [aria-pressed="true"]')).toHaveCount(1);
  await expect(rows.nth(1)).not.toHaveAttribute('title');
});

test('A swatch picked first colours each row clicked after it', async ({ page }) => {
  await page.locator('#theme_light').click();
  await page.locator('td.split').first().click();
  const rows = page.locator('#calcbody tr');
  await page.getByText('Change Colours »').click();
  await page.locator('#palette_picker_4').click();
  await expect(page.locator('#colour_hint')).toHaveText('Green picked. Click a row to colour it.');
  await rows.nth(0).locator('.row_hosts').click();

  // Picking the next colour leaves the row just painted alone
  await page.locator('#palette_picker_6').click();
  await expect(rows.nth(0)).toHaveAttribute('title', 'Colour: Green');
  await rows.nth(1).locator('.note input').click();
  await expect(rows.nth(1)).toHaveAttribute('title', 'Colour: Blue');

  // The colour reset is not a colour, and closing the palette puts the brush down
  await page.locator('#reset_colors').click();
  await page.getByText('« Stop Changing Colours').click();
  await rows.nth(0).locator('.row_hosts').click();
  await expect(page.locator('#calcbody tr[title]')).toHaveCount(0);
  await expect(page.locator('#colour_hint')).toBeHidden();
});

for (const theme of ['light', 'dark']) {
  test(`Subnet links are readable on every row colour in the ${theme} theme`, async ({ page }) => {
    await page.locator(`#theme_${theme}`).click();
    const row = page.locator('#calcbody tr').first();
    await row.locator('.row_hosts').click();
    await page.getByText('Change Colours »').click();
    for (let swatch = 1; swatch <= 10; swatch++) {
      await page.locator(`#palette_picker_${swatch}`).click();
      const contrast = () =>
        row.evaluate(tr => {
          const luminance = (color: string) => {
            const [r, g, b] = color
              .match(/[\d.]+/g)!
              .slice(0, 3)
              .map(part => {
                const value = Number(part) / 255;
                return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
              });
            return 0.2126 * r + 0.7152 * g + 0.0722 * b;
          };
          const link = luminance(getComputedStyle(tr.querySelector('.row_address a')!).color);
          const back = luminance(getComputedStyle(tr).backgroundColor);
          return (Math.max(link, back) + 0.05) / (Math.min(link, back) + 0.05);
        });
      await expect.poll(contrast, `swatch ${swatch}`).toBeGreaterThan(4.5);
    }
  });
}
