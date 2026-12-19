import { test, expect } from '@playwright/test';

// renderTable() keeps rows that did not change. These cover the ways a kept row could go stale.
test.describe('Incremental rendering', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await page.fill('#network', '10.0.0.0');
    await page.fill('#netsize', '16');
    await page.click('#btn_go');
    await page.locator('#calcbody td.split').first().click();
  });

  const row = (page, cidr) => page.locator(`#calcbody tr[aria-label="${cidr}"]`);

  test('splitting one subnet keeps the other row and updates its spans', async ({ page }) => {
    // Small tables are rebuilt whole, so start with four rows
    await row(page, '10.0.128.0/17').locator('td.split').click();
    await row(page, '10.0.0.0/17').locator('td.split').click();
    const kept = row(page, '10.0.128.0/18');
    await kept.evaluate(tr => {
      (tr as any).marker = true;
    });
    await expect(kept.locator('td.split')).toHaveAttribute('colspan', '1');

    await row(page, '10.0.0.0/18').locator('td.split').click();
    expect(await kept.evaluate(tr => (tr as any).marker)).toBe(true);
    await expect(kept.locator('td.split')).toHaveAttribute('colspan', '2');
    await expect(row(page, '10.0.0.0/19').locator('td.join').last()).toHaveAttribute('rowspan', '5');
  });

  test('a color applied in place is removed by Reset', async ({ page }) => {
    await page.click('#colors_word_open');
    await page.click('#palette_picker_6');
    await row(page, '10.0.128.0/17').locator('.row_range').click();
    await expect(row(page, '10.0.128.0/17')).toHaveAttribute('style', /background-color/);
    await page.click('#reset_colors');
    await expect(row(page, '10.0.128.0/17')).not.toHaveAttribute('style', /background-color/);
  });

  test('browser Back undoes a typed note', async ({ page }) => {
    const note = row(page, '10.0.128.0/17').locator('.note input');
    await note.fill('typed');
    await note.blur();
    await page.goBack();
    await expect(row(page, '10.0.128.0/17').locator('.note input')).toHaveValue('');
  });
});
