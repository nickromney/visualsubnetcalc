import { test, expect } from '@playwright/test';

async function setNetwork(page, network, size) {
  await page.fill('#network', network);
  await page.fill('#netsize', size);
  await page.click('#btn_go');
}

test.describe('Fixes made with the speed work', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
  });

  test('loads nothing from another site', async ({ page }) => {
    const others: string[] = [];
    page.on('request', r => {
      if (!r.url().startsWith('https://localhost:8443/') && !r.url().startsWith('data:')) others.push(r.url());
    });
    await page.reload({ waitUntil: 'networkidle' });
    expect(others).toEqual([]);
  });

  test('every icon in use has a local image', async ({ page }) => {
    const missing = await page.$$eval('i.bi', icons =>
      icons.filter(i => !getComputedStyle(i).getPropertyValue('--icon')).map(i => i.className),
    );
    expect(missing).toEqual([]);
  });

  for (const [source, size, suggestion] of [
    ['10.0.0.0', '16', '10.100.0.0'],
    ['10.200.0.0', '16', '10.201.0.0'],
    ['192.168.1.0', '24', '192.168.2.0'],
    ['172.31.0.0', '16', '172.30.0.0'],
    ['10.0.0.0', '8', ''],
  ]) {
    test(`suggests "${suggestion}" as the mirror of ${source}/${size}`, async ({ page }) => {
      await setNetwork(page, source, size);
      await page.click('#generateMirror');
      await expect(page.locator('#mirrorNetwork')).toHaveValue(suggestion);
    });
  }

  test('mirrors the network in the table when the size box was changed without Go', async ({ page }) => {
    await setNetwork(page, '10.0.0.0', '16');
    await page.locator('#calcbody td.split').click();
    await page.fill('#netsize', '24');
    await page.click('#generateMirror');
    await expect(page.locator('#sourceNetworkDisplay')).toHaveText('10.0.0.0/16');
    await page.click('#confirmMirror');
    await expect(page.locator('#network')).toHaveValue('10.100.0.0');
    await expect(page.locator('#netsize')).toHaveValue('16');
    await expect(page.locator('#calcbody .row_address')).toHaveText(['10.100.0.0/17', '10.100.128.0/17']);
  });

  test('labels blocks by their whole range', async ({ page }) => {
    const labels = await page.evaluate(async () => {
      // @ts-ignore served by the page
      const { addressTypeLabel } = await import('/js/net/ipv4.js');
      const blocks: [string, number][] = [
        ['10.0.0.0', 7],
        ['10.0.0.0', 8],
        ['0.0.0.0', 0],
        ['192.168.0.0', 15],
        ['198.18.0.0', 15],
        ['198.16.0.0', 12],
        ['8.0.0.0', 8],
      ];
      return blocks.map(([ip, prefix]) => addressTypeLabel(ip, prefix));
    });
    expect(labels).toEqual(['Mixed', 'RFC1918', 'Mixed', 'Mixed', 'RFC2544', 'Mixed', 'Public']);
  });

  test('hidden Split and Join cells stay hidden after a redraw', async ({ page }) => {
    await page.click('#toggleSplitJoin');
    await page.click('#toggleColumns');
    await expect(page.locator('#calcbody td.split')).toBeHidden();
    await page.click('#toggleSplitJoin');
    await expect(page.locator('#calcbody td.split')).toBeVisible();
  });

  test('auto-allocation is one step in browser history', async ({ page }) => {
    await setNetwork(page, '10.0.0.0', '16');
    await page.locator('#calcbody td.split').click();
    const before = await page.evaluate(() => JSON.stringify(history.state));
    await page.evaluate(() => {
      (document.querySelector('#subnetRequests') as HTMLTextAreaElement).value = 'web /24';
      (document.querySelector('#btn_auto_allocate') as HTMLButtonElement).click();
    });
    expect(await page.evaluate(() => JSON.stringify(history.state))).toContain('web');
    await page.goBack();
    expect(await page.evaluate(() => JSON.stringify(history.state))).toBe(before);
    await expect(page.locator('#calcbody tr')).toHaveCount(2);
    await page.goForward();
    await expect(page.locator('#calcbody .note input').first()).toHaveValue('web');
  });
});
