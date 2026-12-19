import { test, expect } from '@playwright/test';
import { openDesign } from './open-design';

test('CIDR Input Typing', async ({ page }) => {
  await page.goto('/');
  const networkAddress = page.getByRole('textbox', { name: 'Network Address' });
  await networkAddress.click();
  await networkAddress.press('End');
  await networkAddress.press('Shift+Home');
  await networkAddress.press('Delete');
  await page.keyboard.type('192.168.0.0/24');
  await page.getByRole('button', { name: 'Go' }).click();
  await expect(page.getByRole('cell', { name: '192.168.0.0/24 Network Address' })).toContainText('192.168.0.0/24');
});

test('CIDR Input Paste', async ({ page }) => {
  await page.goto('/');
  const networkAddress = page.getByRole('textbox', { name: 'Network Address' });
  await networkAddress.click();
  await networkAddress.press('End');
  await networkAddress.press('Shift+Home');
  // From: https://github.com/microsoft/playwright/issues/2511
  await page.locator('#network').evaluate(formEl => {
    const data = `172.16.0.0/12`;
    const clipboardData = new DataTransfer();
    const dataType = 'text/plain';
    clipboardData.setData(dataType, data);
    const clipboardEvent = new ClipboardEvent('paste', {
      clipboardData,
      dataType,
      data,
    });
    formEl.dispatchEvent(clipboardEvent);
  });

  await page.getByRole('button', { name: 'Go' }).click();
  await expect(page.getByRole('cell', { name: '172.16.0.0/12 Network Address' })).toContainText('172.16.0.0/12');
});

test('About Dialog', async ({ page }) => {
  await page.goto('/');
  await page.locator('#info_icon').click();
  await expect(page.locator('#aboutModalLabel')).toContainText('About Visual Subnet Calculator');
  await expect(page.getByLabel('About Visual Subnet Calculator')).toContainText('Design Tenets');
  await expect(page.getByLabel('About Visual Subnet Calculator')).toContainText('Credits');
  await expect(page.getByLabel('About Visual Subnet Calculator').getByText('Close')).toBeVisible();
});

test('About credits link to the original projects, not to personal sites', async ({ page }) => {
  await page.goto('/');
  const about = page.locator('#aboutModal');
  await expect(about).toContainText('Caesar Kabalan');
  await expect(about.locator('a[href="https://github.com/ckabalan/visualsubnetcalc"]')).toHaveCount(1);
  await expect(about.locator('a[href="https://www.davidc.net/sites/default/subnets/subnets.html"]')).toHaveCount(1);
  await expect(about.locator('a[href*="caesarkabalan.com"], a[href="https://www.davidc.net/"]')).toHaveCount(0);
});

test('GitHub Link', async ({ page, context }) => {
  // Exercise our link and popup contract; upstream GitHub markup is outside
  // this local acceptance boundary and must not require an external account.
  await context.route('https://github.com/**', route =>
    route.fulfill({ status: 200, contentType: 'text/html', body: '<title>Link target fixture</title>' }),
  );
  await page.goto('/');
  const page1Promise = page.waitForEvent('popup');
  await page.getByLabel('GitHub').click();
  const page1 = await page1Promise;
  await expect(page1).toHaveURL('https://github.com/nickromney/visualsubnetcalc');
});

test('Table Header Standard Mode', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#useableHeader')).toContainText('Usable IPs');
});

test('Table Header AWS Mode', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#useableHeader')).toContainText('Usable IPs');
  await page.getByRole('button', { name: 'Tools' }).click();
  await page.getByRole('link', { name: 'Mode - AWS' }).click();
  await expect(page.getByRole('columnheader', { name: 'Usable IPs', exact: true })).toContainText('Usable IPs (AWS)');
  await page.getByRole('link', { name: 'AWS' }).hover();
  await expect(page.getByText('AWS reserves 5 addresses in')).toBeVisible();
});

test('Table Header Azure Mode', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#useableHeader')).toContainText('Usable IPs');
  await page.getByRole('button', { name: 'Tools' }).click();
  await page.getByRole('link', { name: 'Mode - Azure' }).click();
  await expect(page.getByRole('columnheader', { name: 'Usable IPs', exact: true })).toContainText('Usable IPs (Azure)');
  await page.getByRole('link', { name: 'Azure' }).hover();
  await expect(page.getByText('Azure reserves 5 addresses in')).toBeVisible();
});

test('Table Header OCI Mode', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#useableHeader')).toContainText('Usable IPs');
  await page.getByRole('button', { name: 'Tools' }).click();
  await page.getByRole('link', { name: 'Mode - OCI' }).click();
  await expect(page.getByRole('columnheader', { name: 'Usable IPs', exact: true })).toContainText('Usable IPs (OCI)');
  await page.getByRole('link', { name: 'OCI' }).hover();
  await expect(page.getByText('OCI reserves 3 addresses in')).toBeVisible();
});

test('Table Header AWS then Standard', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#useableHeader')).toContainText('Usable IPs');
  await page.getByRole('button', { name: 'Tools' }).click();
  await page.getByRole('link', { name: 'Mode - AWS' }).click();
  await expect(page.getByRole('columnheader', { name: 'Usable IPs', exact: true })).toContainText('Usable IPs (AWS)');
  await page.getByRole('button', { name: 'Tools' }).click();
  await page.getByRole('link', { name: 'Mode - Standard' }).click();
  await expect(page.getByRole('columnheader', { name: 'Usable IPs', exact: true })).toContainText('Usable IPs');
  await expect(page.getByRole('columnheader', { name: 'Usable IPs', exact: true })).not.toContainText('(AWS)');
});

test('Color Palette', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByLabel('Change Colours').locator('span')).toContainText('Change Colours »');
  await page.getByText('Change Colours »').click();
  await expect(page.getByLabel('Colour 1', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Colour 2', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Colour 3', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Colour 4', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Colour 5', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Colour 6', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Colour 7', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Colour 8', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Colour 9', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Colour 10', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Stop Changing Colours').locator('span')).toContainText('« Stop Changing Colours');
  await page.getByText('« Stop Changing Colours').click();
  await expect(page.getByLabel('Change Colours').locator('span')).toContainText('Change Colours »');
});

test('Test Default Colors', async ({ page }) => {
  await openDesign(page, 'test-default-colors');
  await page.getByText('Change Colours »').click();
  // Set the top 10 rows to the default colors and check that they are correct
  await page.getByLabel('Colour 1', { exact: true }).click();
  await page.getByLabel('10.0.0.0/20', { exact: true }).getByLabel('Hosts').click();
  await expect(page.getByRole('row', { name: '10.0.0.0/20' })).toHaveCSS('background-color', 'rgb(139, 58, 58)');
  await page.getByLabel('Colour 2', { exact: true }).click();
  await page.getByLabel('10.0.16.0/20', { exact: true }).getByLabel('Hosts').click();
  await expect(page.getByRole('row', { name: '10.0.16.0/20' })).toHaveCSS('background-color', 'rgb(139, 90, 43)');
  await page.getByLabel('Colour 3', { exact: true }).click();
  await page.getByLabel('10.0.32.0/20', { exact: true }).getByLabel('Hosts').click();
  await expect(page.getByRole('row', { name: '10.0.32.0/20' })).toHaveCSS('background-color', 'rgb(139, 117, 0)');
  await page.getByLabel('Colour 4', { exact: true }).click();
  await page.getByLabel('10.0.48.0/20', { exact: true }).getByLabel('Hosts').click();
  await expect(page.getByRole('row', { name: '10.0.48.0/20' })).toHaveCSS('background-color', 'rgb(46, 125, 50)');
  await page.getByLabel('Colour 5', { exact: true }).click();
  await page.getByLabel('10.0.64.0/20', { exact: true }).getByLabel('Hosts').click();
  await expect(page.getByRole('row', { name: '10.0.64.0/20' })).toHaveCSS('background-color', 'rgb(0, 96, 100)');
  await page.getByLabel('Colour 6', { exact: true }).click();
  await page.getByLabel('10.0.80.0/20', { exact: true }).getByLabel('Hosts').click();
  await expect(page.getByRole('row', { name: '10.0.80.0/20' })).toHaveCSS('background-color', 'rgb(21, 101, 192)');
  await page.getByLabel('Colour 7', { exact: true }).click();
  await page.getByLabel('10.0.96.0/20', { exact: true }).getByLabel('Hosts').click();
  await expect(page.getByRole('row', { name: '10.0.96.0/20' })).toHaveCSS('background-color', 'rgb(106, 27, 154)');
  await page.getByLabel('Colour 8', { exact: true }).click();
  await page.getByLabel('10.0.112.0/20', { exact: true }).getByLabel('Hosts').click();
  await expect(page.getByRole('row', { name: '10.0.112.0/20' })).toHaveCSS('background-color', 'rgb(136, 14, 79)');
  await page.getByLabel('Colour 9', { exact: true }).click();
  await page.getByLabel('10.0.128.0/20', { exact: true }).getByLabel('Hosts').click();
  await expect(page.getByRole('row', { name: '10.0.128.0/20' })).toHaveCSS('background-color', 'rgb(66, 66, 66)');
  await page.getByLabel('Colour 10', { exact: true }).click();
  await page.getByLabel('10.0.144.0/20', { exact: true }).getByLabel('Hosts').click();
  await expect(page.getByRole('row', { name: '10.0.144.0/20' })).toHaveCSS('background-color', 'rgb(97, 97, 97)');
  // Set rows 11 and 12 to Colors 1 and 2 respectively and check that they are correct
  await page.getByLabel('Colour 1', { exact: true }).click();
  await page.getByLabel('10.0.160.0/20', { exact: true }).getByLabel('Hosts').click();
  await expect(page.getByRole('row', { name: '10.0.160.0/20' })).toHaveCSS('background-color', 'rgb(139, 58, 58)');
  await page.getByLabel('Colour 2', { exact: true }).click();
  await page.getByLabel('10.0.176.0/20', { exact: true }).getByLabel('Hosts').click();
  await expect(page.getByRole('row', { name: '10.0.176.0/20' })).toHaveCSS('background-color', 'rgb(139, 90, 43)');
  // Set rows 11 and 12 to Color 10 (white) to make sure you can change colors later
  await page.getByLabel('Colour 10', { exact: true }).click();
  await page.getByLabel('10.0.160.0/20', { exact: true }).getByLabel('Hosts').click();
  await expect(page.getByRole('row', { name: '10.0.160.0/20' })).toHaveCSS('background-color', 'rgb(97, 97, 97)');
  await page.getByLabel('10.0.176.0/20', { exact: true }).getByLabel('Hosts').click();
  await expect(page.getByRole('row', { name: '10.0.176.0/20' })).toHaveCSS('background-color', 'rgb(97, 97, 97)');
  await page.getByText('« Stop Changing Colours').click();
  // Make sure when you're not in color change mode you cannot change colors
  await page.getByLabel('10.0.0.0/20', { exact: true }).getByLabel('Hosts').click();
  // Should still be the old color instead of white (the last palette color selected)
  await expect(page.getByRole('row', { name: '10.0.0.0/20' })).toHaveCSS('background-color', 'rgb(139, 58, 58)');
});
