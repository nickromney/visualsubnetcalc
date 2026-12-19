import { test, expect } from '@playwright/test';
import { importDesign } from './open-design';

test('an old share link explains itself and leaves a working page', async ({ page }) => {
  await page.goto('/index.html?c=1N4IgbiBcIEwgNCARlEBGADAOm7g9GgGwIgDOUoGA5hQL71A');
  await expect(page.locator('#notifyModalDescription')).toContainText('does not open share links');
  await page.keyboard.press('Escape');
  await expect(page.locator('#notifyModal')).toBeHidden();
  await page.locator('#calcbody td.split').click();
  await expect(page.locator('#calcbody tr')).toHaveCount(2);
  expect(page.url()).not.toContain('?c=');
});

for (const text of [
  'not json',
  '{}',
  'null',
  '{"config_version":"2","base_network":"10.0.0.0/16"}',
  '{"config_version":"2","base_network":"10.0.0.0/16","subnets":{}}',
  '{"config_version":"1","subnets":{}}',
  '{"config_version":"2","base_network":"10.0.0.0","subnets":{"10.0.0.0":{}}}',
  '{"config_version":"2","base_network":"10.0.0.0/16","subnets":{"10.0.0.0/24":{}}}',
  '{"config_version":"2","base_network":"10.0.0.0/16","subnets":{"10.0.0.0/16":{"10.0.0.0/99":{},"10.0.128.0/17":{}}}}',
]) {
  test(`importing ${text} keeps the current design`, async ({ page }) => {
    await importDesign(page, text);
    await expect(page.locator('#notifyModalDescription')).toContainText('nothing was imported');
    await expect(page.locator('#calcbody .row_address')).toHaveText('10.0.0.0/16');
    await page.keyboard.press('Escape');
    await page.locator('#calcbody td.split').click();
    await expect(page.locator('#calcbody tr')).toHaveCount(2);
  });
}
