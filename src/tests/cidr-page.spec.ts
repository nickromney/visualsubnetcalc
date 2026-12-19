import { test, expect, type Page } from '@playwright/test';

// The CIDR page explains one block. The calculator's address links open it in the same tab, and Back
// returns to the design that was left.

const fact = (page: Page, name: string) =>
  page.locator('#cidr_facts .cidr-card', { has: page.locator('dt', { hasText: new RegExp(`^${name}$`) }) }).locator('dd');

const boxes = (page: Page) => page.locator('#cidr_bits input[data-group]');
const address = async (page: Page) => await boxes(page).evaluateAll(inputs => inputs.map(input => (input as HTMLInputElement).value));

test.describe('CIDR page', () => {
  test('an address in the calculator opens its block, and Back returns to the design', async ({ page }) => {
    await page.goto('/');
    await page.locator('#calcbody td.split').first().click();
    const note = page.locator('td.note input[data-subnet="10.0.128.0/17"]');
    await note.fill('kept');
    await note.blur();

    await page.locator('#calcbody tr[aria-label="10.0.128.0/17"] .row_address a').click();
    await expect(page).toHaveURL(/\/cidr#10\.0\.128\.0\/17$/);
    expect(await address(page)).toEqual(['10', '0', '128', '0']);
    await expect(page.locator('#cidr_prefix')).toHaveValue('17');
    await expect(fact(page, 'Netmask')).toHaveText('255.255.128.0');
    await expect(fact(page, 'Range of addresses')).toHaveText('10.0.128.0 - 10.0.255.255');
    await expect(fact(page, 'Addresses')).toHaveText('32,768');
    await expect(page.locator('#cidr_bits .cidr-bit.network')).toHaveCount(17);

    // Changing the block there adds no history entries, so one Back is enough
    await page.locator('#cidr_prefix').fill('20');
    await expect(fact(page, 'Netmask')).toHaveText('255.255.240.0');
    await page.goBack();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('#calcbody tr')).toHaveCount(2);
    await expect(note).toHaveValue('kept');
    // The design is still the page's own: the next change is one more step
    await page.locator('#calcbody tr[aria-label="10.0.0.0/17"] td.split').click();
    await expect(page.locator('#calcbody tr')).toHaveCount(3);
    await page.goBack();
    await expect(page.locator('#calcbody tr')).toHaveCount(2);
  });

  test('Back returns to an imported design and its mode, which are not steps in history', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Tools' }).click();
    await page.getByRole('link', { name: 'Import / Export' }).click();
    await page.locator('#importExportArea').fill(
      JSON.stringify({
        config_version: '2',
        base_network: '10.0.0.0/16',
        operating_mode: 'AWS',
        subnets: { '10.0.0.0/16': { '10.0.0.0/17': {}, '10.0.128.0/17': { _note: 'imported' } } },
      }),
    );
    await page.locator('#importBtn').click();
    await expect(page.locator('#calcbody tr')).toHaveCount(2);

    await page.locator('#calcbody tr[aria-label="10.0.128.0/17"] .row_address a').click();
    await expect(page).toHaveURL(/\/cidr#10\.0\.128\.0\/17$/);
    await page.goBack();
    await expect(page.locator('#calcbody tr')).toHaveCount(2);
    await expect(page.locator('td.note input[data-subnet="10.0.128.0/17"]')).toHaveValue('imported');
    await expect(page.locator('#useableHeader')).toContainText('AWS');
  });

  test('a fragment that is not properly encoded shows the example', async ({ page }) => {
    await page.goto('/cidr#%');
    await expect(fact(page, 'Network')).toHaveText('10.0.0.0/16');
  });

  test('the tabs lead to all three pages', async ({ page }) => {
    await page.goto('/');
    await page.locator('.family-switch a', { hasText: 'CIDR' }).click();
    await expect(page).toHaveURL(/\/cidr/);
    await expect(page.locator('.family-switch a[aria-current="page"]')).toHaveText('CIDR');
    await expect(fact(page, 'Network')).toHaveText('10.0.0.0/16');
    await page.locator('.family-switch a', { hasText: 'IPv6' }).click();
    await expect(page).toHaveURL(/\/ipv6$/);
  });

  test('the boxes are the editor: typing, the separator key and a wrong value', async ({ page }) => {
    await page.goto('/cidr#192.168.1.0/24');
    await expect(fact(page, 'Type')).toHaveText('RFC1918');
    // Typed as an address would be, the dot and the slash move to the next box
    await boxes(page).first().click();
    await page.keyboard.type('172.16.5.9/12');
    await expect(page.locator('#cidr_prefix')).toHaveValue('12');
    expect(await address(page)).toEqual(['172', '16', '5', '9']);
    await expect(fact(page, 'Network')).toHaveText('172.16.0.0/12');
    await expect(fact(page, 'Address typed')).toContainText('172.16.5.9');
    await expect(page).toHaveURL(/#172\.16\.5\.9\/12$/);

    // A value the box cannot hold changes nothing, and leaving the box puts the last good value back
    await boxes(page).nth(1).fill('999');
    await expect(boxes(page).nth(1)).toHaveClass(/is-invalid/);
    await expect(page.locator('#cidr_error')).toContainText('0 to 255');
    await expect(fact(page, 'Network')).toHaveText('172.16.0.0/12');
    await page.locator('#cidr_prefix').click();
    await expect(boxes(page).nth(1)).toHaveValue('16');
    await expect(page.locator('#cidr_error')).toBeHidden();
  });

  test('a bit can be clicked, and the slider sets the prefix length', async ({ page }) => {
    await page.goto('/cidr#192.168.1.0/24');
    await page.locator('#cidr_bits [data-bit="31"]').click();
    expect(await address(page)).toEqual(['192', '168', '1', '1']);
    await expect(fact(page, 'Network')).toHaveText('192.168.1.0/24');
    await page.locator('#cidr_slider').fill('30');
    await expect(page.locator('#cidr_prefix')).toHaveValue('30');
    await expect(fact(page, 'Netmask')).toHaveText('255.255.255.252');
  });

  test('a whole block pasted into a box replaces the block, in either family', async ({ page, browserName }) => {
    test.skip(browserName === 'firefox', 'Firefox gives a paste event made by a script no clipboard text');
    await page.goto('/cidr');
    const paste = (text: string) =>
      boxes(page)
        .first()
        .evaluate((input, text) => {
          const data = new DataTransfer();
          data.setData('text', text);
          input.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
        }, text);
    await paste('172.16.0.0/12');
    await expect(fact(page, 'Netmask')).toHaveText('255.240.0.0');
    await paste('2001:db8:1::/56');
    await expect(boxes(page)).toHaveCount(8);
    await expect(fact(page, 'Network')).toHaveText('2001:db8:1::/56');
    await paste('172.16.0.999');
    await expect(page.locator('#cidr_error')).toContainText('not an IPv4 or IPv6 block');
    await expect(fact(page, 'Network')).toHaveText('2001:db8:1::/56');
  });

  test('an IPv6 block is explained too', async ({ page }) => {
    await page.goto('/ipv6');
    await page.locator('#calcbody .row_address a').click();
    await expect(page).toHaveURL(/\/cidr#2001:db8::\/48$/);
    expect(await address(page)).toEqual(['2001', 'db8', '0', '0', '0', '0', '0', '0']);
    await expect(page.locator('#cidr_bits .cidr-bit')).toHaveCount(128);
    await expect(page.locator('#cidr_bits .cidr-bit.network')).toHaveCount(48);
    await expect(fact(page, 'Written in full')).toHaveText('2001:0db8:0000:0000:0000:0000:0000:0000');
    await expect(fact(page, '/64 networks')).toHaveText('65,536');
    await boxes(page).nth(3).fill('ff');
    await expect(fact(page, 'Address typed')).toContainText('2001:db8:0:ff::');
    await page.goBack();
    await expect(page).toHaveURL(/\/ipv6$/);
    await expect(page.locator('#calcbody tr')).toHaveCount(1);
  });

  test('the family buttons start an example of each', async ({ page }) => {
    await page.goto('/cidr');
    await page.locator('[data-example]', { hasText: 'IPv6' }).click();
    await expect(fact(page, 'Network')).toHaveText('2001:db8::/48');
    await page.locator('[data-example]', { hasText: 'IPv4' }).click();
    await expect(fact(page, 'Network')).toHaveText('10.0.0.0/16');
  });
});
