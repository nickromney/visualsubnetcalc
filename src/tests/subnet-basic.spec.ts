import { test, expect } from '@playwright/test';
import { openDesign } from './open-design';

async function getClipboardText(page) {
  return page.evaluate(async () => {
    return await navigator.clipboard.readText();
  });
}

test('Renders Max Depth /0 to /32', async ({ page }) => {
  await page.goto('/');
  const networkAddress = page.getByRole('textbox', { name: 'Network Address' });
  await networkAddress.click();
  await networkAddress.press('Shift+Home');
  await networkAddress.fill('0.0.0.0');
  await networkAddress.press('Tab');
  await page.getByLabel('Network Size').fill('0');
  await page.getByRole('button', { name: 'Go' }).click();
  await page.getByRole('cell', { name: '0.0.0.0/0 Split' }).click();
  await page.getByRole('cell', { name: '0.0.0.0/1 Split' }).click();
  await page.getByRole('cell', { name: '0.0.0.0/2 Split' }).click();
  await page.getByRole('cell', { name: '0.0.0.0/3 Split' }).click();
  await page.getByRole('cell', { name: '0.0.0.0/4 Split' }).click();
  await page.getByRole('cell', { name: '0.0.0.0/5 Split' }).click();
  await page.getByRole('cell', { name: '0.0.0.0/6 Split' }).click();
  await page.getByRole('cell', { name: '0.0.0.0/7 Split' }).click();
  await page.getByRole('cell', { name: '0.0.0.0/8 Split' }).click();
  await page.getByRole('cell', { name: '0.0.0.0/9 Split' }).click();
  await page.getByRole('cell', { name: '0.0.0.0/10 Split' }).click();
  await page.getByRole('cell', { name: '0.0.0.0/11 Split' }).click();
  await page.getByRole('cell', { name: '0.0.0.0/12 Split' }).click();
  await page.getByRole('cell', { name: '0.0.0.0/13 Split' }).click();
  await page.getByRole('cell', { name: '0.0.0.0/14 Split' }).click();
  await page.getByRole('cell', { name: '0.0.0.0/15 Split' }).click();
  await page.getByRole('cell', { name: '0.0.0.0/16 Split' }).click();
  await page.getByRole('cell', { name: '0.0.0.0/17 Split' }).click();
  await page.getByRole('cell', { name: '0.0.0.0/18 Split' }).click();
  await page.getByRole('cell', { name: '0.0.0.0/19 Split' }).click();
  await page.getByRole('cell', { name: '0.0.0.0/20 Split' }).click();
  await page.getByRole('cell', { name: '0.0.0.0/21 Split' }).click();
  await page.getByRole('cell', { name: '0.0.0.0/22 Split' }).click();
  await page.getByRole('cell', { name: '0.0.0.0/23 Split' }).click();
  await page.getByRole('cell', { name: '0.0.0.0/24 Split' }).click();
  await page.getByRole('cell', { name: '0.0.0.0/25 Split' }).click();
  await page.getByRole('cell', { name: '0.0.0.0/26 Split' }).click();
  await page.getByRole('cell', { name: '0.0.0.0/27 Split' }).click();
  await page.getByRole('cell', { name: '0.0.0.0/28 Split' }).click();
  await page.getByRole('cell', { name: '0.0.0.0/29 Split' }).click();
  await page.getByRole('cell', { name: '0.0.0.0/30 Split' }).click();
  await page.getByRole('cell', { name: '0.0.0.0/31 Split' }).click();
  await expect(page.getByLabel('0.0.0.0/32', { exact: true }).getByLabel('Network Address')).toContainText('0.0.0.0/32');
  await expect(page.getByLabel('0.0.0.0/32', { exact: true }).getByLabel('Range of Addresses')).toContainText('0.0.0.0');
  await expect(page.getByLabel('0.0.0.0/32', { exact: true }).getByLabel('Usable IPs')).toContainText('0.0.0.0');
  await expect(page.getByLabel('0.0.0.0/32', { exact: true }).getByLabel('Hosts')).toContainText('1');
  await expect(page.getByLabel('0.0.0.0/32', { exact: true }).getByLabel('Split', { exact: true })).toContainText('/32');
  await expect(page.getByLabel('/31 Join')).toContainText('/31');
  await expect(page.getByLabel('128.0.0.0/1', { exact: true }).getByLabel('Network Address')).toContainText('128.0.0.0/1');
});

test('Change To 192.168.0.0/24', async ({ page }) => {
  await page.goto('/');
  const networkAddress = page.getByRole('textbox', { name: 'Network Address' });
  await networkAddress.click();
  await networkAddress.fill('192.168.0.0');
  await page.getByLabel('Network Size').click();
  await page.getByLabel('Network Size').fill('24');
  await page.getByRole('button', { name: 'Go' }).click();
  await expect(page.getByLabel('192.168.0.0/24', { exact: true }).getByLabel('Network Address')).toContainText('192.168.0.0/24');
  await expect(page.getByLabel('192.168.0.0/24', { exact: true }).getByLabel('Range of Addresses')).toContainText('192.168.0.0 - 192.168.0.255');
  await expect(page.getByLabel('192.168.0.0/24', { exact: true }).getByLabel('Usable IPs')).toContainText('192.168.0.1 - 192.168.0.254');
  await expect(page.getByLabel('192.168.0.0/24', { exact: true }).getByLabel('Hosts')).toContainText('254');
  await expect(page.getByLabel('192.168.0.0/24', { exact: true }).getByLabel('Split', { exact: true })).toContainText('/24');
  await expect(page.getByRole('textbox', { name: '192.168.0.0/24 Note' })).toBeEmpty();
});

test('Deep /32 Split', async ({ page }) => {
  await page.goto('/');
  await page.locator('td.split[data-subnet="10.0.0.0/16"]').click();
  await page.locator('td.split[data-subnet="10.0.128.0/17"]').click();
  await page.locator('td.split[data-subnet="10.0.128.0/18"]').click();
  await page.locator('td.split[data-subnet="10.0.160.0/19"]').click();
  await page.locator('td.split[data-subnet="10.0.176.0/20"]').click();
  await page.locator('td.split[data-subnet="10.0.184.0/21"]').click();
  await page.locator('td.split[data-subnet="10.0.176.0/21"]').click();
  await page.locator('td.split[data-subnet="10.0.176.0/22"]').click();
  await page.locator('td.split[data-subnet="10.0.176.0/23"]').click();
  await page.locator('td.split[data-subnet="10.0.176.0/24"]').click();
  await page.locator('td.split[data-subnet="10.0.176.0/25"]').click();
  await page.locator('td.split[data-subnet="10.0.176.0/26"]').click();
  await page.locator('td.split[data-subnet="10.0.176.0/27"]').click();
  await page.locator('td.split[data-subnet="10.0.176.0/28"]').click();
  await page.locator('td.split[data-subnet="10.0.176.0/29"]').click();
  await page.locator('td.split[data-subnet="10.0.176.0/30"]').click();
  await page.locator('td.split[data-subnet="10.0.176.0/31"]').click();
  await page.getByRole('textbox', { name: '10.0.176.0/32 Note' }).click();
  await page.getByRole('textbox', { name: '10.0.176.0/32 Note' }).fill('Test Text');
  await page.getByText('Change Colours »').click();
  await page.locator('#palette_picker_6').click();
  await page.getByLabel('10.0.176.0/32', { exact: true }).getByLabel('Hosts').click();
  await page.getByText('« Stop Changing Colours').click();
  const networkAddress = page.getByRole('textbox', { name: 'Network Address' });
  await networkAddress.click();
  await networkAddress.fill('99.0.0.0');
  await page.getByRole('button', { name: 'Go' }).click();
  await expect(page.getByLabel('99.0.176.0/32', { exact: true }).getByLabel('Network Address')).toContainText('99.0.176.0/32');
  await expect(page.getByLabel('99.0.176.0/32', { exact: true }).getByLabel('Hosts')).toContainText('1');
  await expect(page.getByRole('textbox', { name: '99.0.176.0/32 Note' })).toHaveValue('Test Text');
  await expect(page.getByLabel('99.0.176.0/32', { exact: true }).getByLabel('Split', { exact: true })).toContainText('/32');
});

test('Usable IPs - Standard', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Tools' }).click();
  await page.getByRole('link', { name: 'Mode - Standard' }).click();
  await expect(page.getByLabel('10.0.0.0/16', { exact: true }).getByLabel('Usable IPs')).toContainText('10.0.0.1 - 10.0.255.254');
});

test('Usable IPs - AWS', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Tools' }).click();
  await page.getByRole('link', { name: 'Mode - AWS' }).click();
  await expect(page.getByLabel('10.0.0.0/16', { exact: true }).getByLabel('Usable IPs')).toContainText('10.0.0.4 - 10.0.255.254');
});

test('Usable IPs - Azure', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Tools' }).click();
  await page.getByRole('link', { name: 'Mode - Azure' }).click();
  await expect(page.getByLabel('10.0.0.0/16', { exact: true }).getByLabel('Usable IPs')).toContainText('10.0.0.4 - 10.0.255.254');
});

test('Usable IPs - OCI', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Tools' }).click();
  await page.getByRole('link', { name: 'Mode - OCI' }).click();
  await expect(page.getByLabel('10.0.0.0/16', { exact: true }).getByLabel('Usable IPs')).toContainText('10.0.0.2 - 10.0.255.254');
});

test('Usable IPs - GCP', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Tools' }).click();
  await page.getByRole('link', { name: 'Mode - GCP' }).click();
  // Google keeps the first two and the last two addresses
  await expect(page.getByLabel('10.0.0.0/16', { exact: true }).getByLabel('Usable IPs')).toContainText('10.0.0.2 - 10.0.255.253');
  await expect(page.locator('#calcbody .row_hosts')).toHaveText('65532');
  await expect(page.getByRole('columnheader', { name: 'Usable IPs', exact: true })).toContainText('Usable IPs (GCP)');
  await page.getByRole('link', { name: 'GCP', exact: true }).hover();
  await expect(page.getByText('GCP reserves 4 addresses in')).toBeVisible();
});

test('GCP mode stops at /29', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Network Size').fill('29');
  await page.getByRole('button', { name: 'Go' }).click();
  await page.getByRole('button', { name: 'Tools' }).click();
  await page.getByRole('link', { name: 'Mode - GCP' }).click();
  await expect(page.locator('#calcbody .row_usable')).toHaveText('10.0.0.2 - 10.0.0.5');
  await expect(page.locator('#calcbody .row_hosts')).toHaveText('4');
  await page.getByRole('cell', { name: '10.0.0.0/29 Split' }).click();
  await expect(page.locator('#notifyModalDescription')).toContainText('The minimum IPv4 subnet size for GCP is /29.');
  await expect(page.locator('#calcbody .row_address')).toHaveText(['10.0.0.0/29']);
});

test('Note Splitting', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Note Split/Join').click();
  await page.getByLabel('Note Split/Join').fill('This should be duplicated!');
  await page.getByRole('cell', { name: '/16 Split' }).click();
  await expect(page.getByRole('textbox', { name: '10.0.0.0/17 Note' })).toHaveValue('This should be duplicated!');
  await expect(page.getByRole('textbox', { name: '10.0.128.0/17 Note' })).toHaveValue('This should be duplicated!');
});

test('Note Joining Same', async ({ page }) => {
  await openDesign(page, 'note-joining-same');
  await page.getByLabel('/16 Join').click();
  await expect(page.getByLabel('Note Split/Join')).toHaveValue('This should be duplicated!');
});

test('Note Joining Different', async ({ page }) => {
  await openDesign(page, 'note-joining-different');
  await page.getByLabel('/16 Join').click();
  await expect(page.getByLabel('Note Split/Join')).toBeEmpty();
});

test('Color Splitting', async ({ page }) => {
  await page.goto('/');
  await page.getByText('Change Colours »').click();
  await page.getByLabel('Colour 5').click();
  await page.getByLabel('10.0.0.0/16', { exact: true }).getByLabel('Hosts').click();
  await page.getByText('« Stop Changing Colours').click();
  await page.locator('td.split[data-subnet="10.0.0.0/16"]').click();
  await expect(page.getByRole('row', { name: '10.0.0.0/17' })).toHaveCSS('background-color', 'rgb(0, 96, 100)');
  await expect(page.getByRole('row', { name: '10.0.128.0/17' })).toHaveCSS('background-color', 'rgb(0, 96, 100)');
});

test('Color Joining Same', async ({ page }) => {
  await openDesign(page, 'color-joining-same');
  await page.getByLabel('/16 Join').click();
  await expect(page.getByRole('row', { name: '10.0.0.0/16' })).toHaveCSS('background-color', 'rgb(155, 246, 255)');
});

test('Color Joining Different', async ({ page }) => {
  await openDesign(page, 'test');
  await page.getByLabel('/16 Join').click();
  await expect(page.getByRole('row', { name: '10.0.0.0/16' })).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
});

//test('Test', async ({ page }) => {
//  await page.goto('/');
//});
