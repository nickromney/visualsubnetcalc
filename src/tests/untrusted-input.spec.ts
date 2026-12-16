import { test, expect } from '@playwright/test';

// Share links and imported JSON are written by other people. Nothing in them may run as HTML.
const PAYLOAD = '"><img src=x onerror="window.injected=true">';

async function openShareLink(page, config) {
  await page.goto('/');
  const query = await page.evaluate(
    // @ts-ignore global from lz-string
    (c) => '?c=1' + LZString.compressToEncodedURIComponent(JSON.stringify(c)),
    config,
  );
  await page.goto('/index.html' + query);
}

async function expectNoInjection(page) {
  await page.waitForTimeout(300);
  await expect(page.locator('#calcbody img, #allocation_results img')).toHaveCount(0);
  // @ts-ignore set by the payload
  expect(await page.evaluate(() => window.injected)).toBeUndefined();
}

test.describe('Untrusted input', () => {
  test('a note in a share link is shown as text', async ({ page }) => {
    await openShareLink(page, { v: '2', b: '10.0.0.0/16', s: { '0g': { n: PAYLOAD } } });
    await expect(page.locator('#calcbody .note input')).toHaveValue(PAYLOAD);
    await expectNoInjection(page);
  });

  test('a color that is not hex is ignored', async ({ page }) => {
    for (const c of ['red' + PAYLOAD, '#ffffff;background-image:url(//example.invalid/x)']) {
      await openShareLink(page, { v: '2', b: '10.0.0.0/16', s: { '0g': { c } } });
      await expect(page.locator('#calcbody tr')).not.toHaveAttribute('style', /.*/);
      await expectNoInjection(page);
    }
  });

  test('a version 1 subnet key cannot add elements', async ({ page }) => {
    await openShareLink(page, { v: '1', s: { ['10.0.0.0' + PAYLOAD + '/16']: {} } });
    await expectNoInjection(page);
  });

  test('a subnet name in auto-allocation is shown as text', async ({ page }) => {
    await page.goto('/');
    await page.evaluate((name) => {
      (document.querySelector('#subnetRequests') as HTMLTextAreaElement).value = `${name} /24`;
      (document.querySelector('#btn_auto_allocate') as HTMLButtonElement).click();
    }, PAYLOAD);
    await expect(page.locator('#allocation_results')).toContainText('onerror');
    await expectNoInjection(page);
  });

  test('a quote in a note survives a re-render', async ({ page }) => {
    await page.goto('/');
    await page.locator('#calcbody .note input').fill('the "blue" VPC & <spare>');
    await page.locator('#calcbody .note input').blur();
    await page.locator('#calcbody td.split').click();
    await expect(page.locator('#calcbody .note input').first()).toHaveValue('the "blue" VPC & <spare>');
  });

  test('resetting colors keeps the cloud mode host counts', async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => document.getElementById('dropdown_aws')!.click());
    const before = await page.locator('#calcbody .row_hosts').innerText();
    await page.evaluate(() => document.getElementById('reset_colors')!.click());
    await expect(page.locator('#calcbody .row_hosts')).toHaveText(before);
  });
});
