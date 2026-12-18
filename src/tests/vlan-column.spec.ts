import { test, expect, type Page } from '@playwright/test';

// The VLAN column: one of the additional columns, typed into like a note and saved with the design.

const vlan = (page: Page, subnet: string) => page.getByRole('row', { name: subnet, exact: true }).locator('.row_vlan input');

async function exported(page: Page) {
  await page.getByRole('button', { name: 'Tools' }).click();
  await page.getByRole('link', { name: 'Import / Export' }).click();
  const text = await page.locator('#importExportArea').inputValue();
  await page.locator('#importExportModal').getByRole('button', { name: 'Close' }).first().click();
  return JSON.parse(text);
}

async function importDesign(page: Page, design: unknown) {
  await page.getByRole('button', { name: 'Tools' }).click();
  await page.getByRole('link', { name: 'Import / Export' }).click();
  await page.locator('#importExportArea').fill(JSON.stringify(design));
  await page.locator('#importBtn').click();
}

for (const path of ['/', '/ipv6']) {
  const base = path === '/' ? '10.0.0.0/16' : '2001:db8::/48';
  const [lower, upper] = path === '/' ? ['10.0.0.0/17', '10.0.128.0/17'] : ['2001:db8::/49', '2001:db8:0:8000::/49'];

  test.describe(`VLAN column on ${path}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.goto(path);
    });

    test('is hidden until the additional columns are shown', async ({ page }) => {
      await expect(page.locator('#vlanHeader')).toBeHidden();
      await expect(vlan(page, base)).toBeHidden();
      await page.locator('#toggleColumns').click();
      await expect(page.locator('#vlanHeader')).toBeVisible();
      await expect(vlan(page, base)).toBeVisible();
    });

    test('is saved with the design and comes back on import', async ({ page }) => {
      await page.locator('#toggleColumns').click();
      await page.getByRole('cell', { name: `${base} Split` }).click();
      await vlan(page, upper).fill('120');
      await vlan(page, upper).blur();
      const design = await exported(page);
      expect(design.subnets[base]).toEqual({ [lower]: {}, [upper]: { _vlan: '120' } });

      await page.reload();
      await importDesign(page, design);
      await page.locator('#toggleColumns').click();
      await expect(vlan(page, upper)).toHaveValue('120');
      await expect(vlan(page, lower)).toHaveValue('');
    });

    test('refuses text that is not a VLAN ID, and keeps what was saved', async ({ page }) => {
      await page.locator('#toggleColumns').click();
      await vlan(page, base).fill('100');
      await vlan(page, base).blur();
      for (const bad of ['0', '4095', 'abc', '12.5']) {
        await vlan(page, base).fill(bad);
        await vlan(page, base).blur();
        await expect(vlan(page, base)).toHaveClass(/is-invalid/);
        expect((await exported(page)).subnets[base]).toEqual({ _vlan: '100' });
      }
      await vlan(page, base).fill('4094');
      await vlan(page, base).blur();
      await expect(vlan(page, base)).not.toHaveClass(/is-invalid/);
      expect((await exported(page)).subnets[base]).toEqual({ _vlan: '4094' });

      await vlan(page, base).fill('');
      await vlan(page, base).blur();
      expect((await exported(page)).subnets[base]).toEqual({});
    });

    test('follows split and join as a note does', async ({ page }) => {
      await page.locator('#toggleColumns').click();
      await vlan(page, base).fill('30');
      await vlan(page, base).blur();
      await page.getByRole('cell', { name: `${base} Split` }).click();
      await expect(vlan(page, lower)).toHaveValue('30');
      await expect(vlan(page, upper)).toHaveValue('30');

      // Different VLANs cancel out on join, because choosing one would be a guess
      await vlan(page, upper).fill('31');
      await vlan(page, upper).blur();
      await page.getByRole('cell', { name: `${base} Join` }).click();
      await expect(vlan(page, base)).toHaveValue('');
    });

    test('Back undoes a VLAN', async ({ page }) => {
      await page.locator('#toggleColumns').click();
      await vlan(page, base).fill('7');
      await vlan(page, base).blur();
      await expect(vlan(page, base)).toHaveValue('7');
      await page.goBack();
      await expect(vlan(page, base)).toHaveValue('');
    });

    test('import leaves out a VLAN that is not an ID', async ({ page }) => {
      await importDesign(page, {
        config_version: '2',
        base_network: base,
        subnets: { [base]: { [lower]: { _vlan: '<b>9</b>' }, [upper]: { _vlan: 200 } } },
      });
      await page.locator('#toggleColumns').click();
      await expect(vlan(page, lower)).toHaveValue('');
      await expect(vlan(page, upper)).toHaveValue('200');
    });
  });
}

test('Copy Table and Mirror carry the VLAN in the last column', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'reading the clipboard needs a permission only Chromium grants');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  await page.locator('#toggleColumns').click();
  await page.getByRole('cell', { name: '10.0.0.0/16 Split' }).click();
  await vlan(page, '10.0.128.0/17').fill('120');
  await vlan(page, '10.0.128.0/17').blur();

  await page.locator('#copyTable').click();
  await expect(page.locator('#copyTable')).toContainText('Copied');
  const lines = (await page.evaluate(() => navigator.clipboard.readText())).split('\n').map(line => line.split('\t'));
  expect(lines[0]?.at(-1)).toBe('VLAN');
  expect(lines.find(line => line[0] === '10.0.128.0/17')?.at(-1)).toBe('120');
  expect(lines.find(line => line[0] === '10.0.0.0/17')?.at(-1)).toBe('');

  // Replacing the source with the mirror keeps each subnet's VLAN
  await page.locator('#generateMirror').click();
  await page.locator('#mirrorNetwork').fill('10.200.0.0');
  await page.locator('#confirmMirror').click();
  await expect(vlan(page, '10.200.128.0/17')).toHaveValue('120');
});
