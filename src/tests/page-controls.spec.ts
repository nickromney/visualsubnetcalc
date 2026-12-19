import { test, expect } from '@playwright/test';

test.describe('Dialogs, menu, panels and tooltips', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
  });

  test('the Tools menu works from the keyboard and closes on an outside click', async ({ page }) => {
    const tools = page.getByRole('button', { name: 'Tools' });
    const menu = page.locator('.dropdown-menu');
    await tools.focus();
    await page.keyboard.press('ArrowDown');
    await expect(menu).toBeVisible();
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('#dropdown_aws')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(tools).toBeFocused();
    await tools.click();
    await expect(menu).toBeVisible();
    await page.locator('h1').click();
    await expect(menu).toBeHidden();
  });

  test('a dialog takes focus, closes outside the box and gives focus back', async ({ page }) => {
    await page.locator('#generateMirror').click();
    await expect(page.locator('#mirrorModal')).toBeVisible();
    expect(await page.evaluate(() => !!document.activeElement?.closest('#mirrorModal'))).toBe(true);
    await page.mouse.click(5, 5);
    await expect(page.locator('#mirrorModal')).toBeHidden();
    await expect(page.locator('#generateMirror')).toBeFocused();
  });

  test('opening one feature panel closes the other', async ({ page }) => {
    await page.locator('#info_icon').click();
    await page.locator('[data-bs-target="#autoAllocateFeature"]').click();
    await expect(page.locator('#autoAllocateFeature')).toBeVisible();
    await page.locator('[data-bs-target="#mirrorFeature"]').click();
    await expect(page.locator('#mirrorFeature')).toBeVisible();
    await expect(page.locator('#autoAllocateFeature')).toBeHidden();
  });

  test('the welcome message can be dismissed', async ({ page }) => {
    await page.locator('.alert-dismissible .btn-close').click();
    await expect(page.locator('.alert-dismissible')).toHaveCount(0);
  });

  test('a field error goes away once the value is valid', async ({ page }) => {
    await page.fill('#network', '10x0x0x0');
    await page.locator('#netsize').focus();
    await expect(page.locator('.tooltip')).toHaveText('Must be a valid IPv4 Address');
    await page.fill('#network', '10.0.0.0');
    await expect(page.locator('.tooltip')).toHaveCount(0);
  });
});
