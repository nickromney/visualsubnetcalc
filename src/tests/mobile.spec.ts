import { expect, test, type Page } from '@playwright/test';
import { importDesign } from './open-design';

// A phone held upright. Up to 640px wide the table is drawn as a list (table.ts, and "A phone" in main.css).
const PHONE = { width: 390, height: 844 };

/** How far the page can be scrolled sideways. 0 when it fits the screen. */
const sidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

const rows = (page: Page) => page.locator('#calcbody tr:not(.spacer)');

test.describe('On a phone', () => {
  test.use({ viewport: PHONE });

  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#calcbody .row_address a')).toHaveText('10.0.0.0/16');
  });

  for (const path of ['/', '/ipv6', '/cidr#10.0.0.0/16', '/cidr#2001:db8::/48']) {
    test(`${path} fits the screen`, async ({ page }) => {
      for (const width of [320, 390]) {
        await page.setViewportSize({ width, height: 700 });
        await page.goto(path);
        await page.reload();
        await expect(page.locator('.family-banner')).toBeVisible();
        expect(await sidewaysScroll(page), `${width}px wide`).toBeLessThanOrEqual(0);
      }
    });
  }

  test('the banner holds the title, the three pages and the icons', async ({ page }) => {
    const banner = (await page.locator('.family-banner').boundingBox())!;
    for (const selector of ['#faq_icon', '#info_icon', '.family-switch']) {
      const box = (await page.locator(selector).boundingBox())!;
      expect(box.x, selector).toBeGreaterThanOrEqual(banner.x);
      expect(box.x + box.width, selector).toBeLessThanOrEqual(banner.x + banner.width);
      expect(box.y + box.height, selector).toBeLessThanOrEqual(banner.y + banner.height);
    }
  });

  test('every row has its own Split and Join, and a deep design still fits', async ({ page }) => {
    await expect(page.locator('#calc')).toHaveClass(/compact/);
    // The base network has nothing to join
    await expect(rows(page).first().locator('td.join')).toHaveCount(0);

    for (let depth = 0; depth < 8; depth++) await rows(page).first().locator('td.split').click();
    await expect(rows(page)).toHaveCount(9);
    expect(await sidewaysScroll(page)).toBeLessThanOrEqual(0);
    for (const row of await rows(page).all()) {
      await expect(row.locator('td.split')).toBeVisible();
      await expect(row.locator('td.join')).toHaveCount(1);
      const split = (await row.locator('td.split').boundingBox())!;
      expect(split.width).toBeGreaterThanOrEqual(44);
      expect(split.height).toBeGreaterThanOrEqual(44);
    }

    // Join on a row joins the subnet the row is in
    await expect(rows(page).last()).toHaveAttribute('aria-label', '10.0.128.0/17');
    await expect(rows(page).last().locator('td.join')).toHaveText('/16');
    await rows(page).nth(1).locator('td.join').click();
    await expect(rows(page)).toHaveCount(8);
    await rows(page).last().locator('td.join').click();
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toHaveAttribute('aria-label', '10.0.0.0/16');
  });

  test('a row shows the range, the usable addresses, the hosts and a note field', async ({ page }) => {
    await rows(page).first().locator('td.split').click();
    const row = rows(page).first();
    await expect(row.locator('.row_address')).toHaveText('10.0.0.0/17');
    await expect(row.locator('.row_range')).toBeVisible();
    await expect(row.locator('.row_usable')).toBeVisible();
    await expect(row.locator('.row_hosts')).toHaveText('32766');
    await expect(page.locator('#calc thead')).toBeHidden();

    await row.locator('.note input').fill('Web tier');
    await row.locator('.note input').blur();
    await rows(page).last().locator('td.split').click();
    await expect(rows(page).first().locator('.note input')).toHaveValue('Web tier');
  });

  test('Show Additional Columns adds the mask, type and VLAN to each row', async ({ page }) => {
    await page.click('#toggleColumns');
    const row = rows(page).first();
    await expect(row.locator('.row_mask')).toHaveText('255.255.0.0');
    await expect(row.locator('.row_type')).toHaveText('RFC1918');
    await row.locator('.row_vlan input').fill('120');
    await row.locator('.row_vlan input').blur();
    // The address already says these two
    await expect(row.locator('.row_ip')).toBeHidden();
    await expect(row.locator('.row_cidr')).toBeHidden();
    expect(await sidewaysScroll(page)).toBeLessThanOrEqual(0);

    await page.click('#toggleColumns');
    await expect(row.locator('.row_mask')).toHaveCount(0);
  });

  test('Hide Split/Join leaves a list to read', async ({ page }) => {
    await rows(page).first().locator('td.split').click();
    await page.click('#toggleSplitJoin');
    await expect(page.locator('td.split').first()).toBeHidden();
    await expect(page.locator('td.join').first()).toBeHidden();
    const row = (await rows(page).first().boundingBox())!;
    const note = (await rows(page).first().locator('.note input').boundingBox())!;
    expect(note.width).toBeGreaterThan(row.width - 60);
  });

  test('Enter in the network form presses Go', async ({ page }) => {
    await page.fill('#network', '192.168.0.0');
    await page.fill('#netsize', '24');
    await page.press('#netsize', 'Enter');
    await expect(page.locator('#calcbody .row_address a')).toHaveText('192.168.0.0/24');
  });

  test('the swatches stay on screen while rows are coloured', async ({ page }) => {
    for (let count = 0; count < 4; count++) await rows(page).first().locator('td.split').click();
    await page.locator('#colors_word_open').click();
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page.locator('#palette_picker_4')).toBeInViewport();
    await page.locator('#palette_picker_4').click();
    await rows(page).first().locator('.row_range').click();
    await expect(rows(page).first()).toHaveAttribute('title', /Colour: /);
    expect(await sidewaysScroll(page)).toBeLessThanOrEqual(0);
  });

  test('turning the phone gives the table, and turning it back gives the list', async ({ page }) => {
    await rows(page).first().locator('td.split').click();
    await rows(page).first().locator('.note input').fill('Kept');
    await rows(page).first().locator('.note input').blur();

    await page.setViewportSize({ width: 844, height: 390 });
    await expect(page.locator('#calc')).not.toHaveClass(/compact/);
    await expect(page.locator('#calc thead')).toBeVisible();
    // One Join cell beside both rows, as on a desktop
    await expect(page.locator('td.join')).toHaveCount(1);
    await expect(page.locator('td.join')).toHaveAttribute('rowspan', '2');
    await expect(rows(page).first().locator('.note input')).toHaveValue('Kept');

    await page.setViewportSize(PHONE);
    await expect(page.locator('#calc')).toHaveClass(/compact/);
    await expect(page.locator('td.join')).toHaveCount(2);
    await expect(rows(page).first().locator('.note input')).toHaveValue('Kept');
  });

  test('a printed page has the table', async ({ page }) => {
    await rows(page).first().locator('td.split').click();
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('#calc')).not.toHaveClass(/compact/);
    await expect(page.locator('td.join')).toHaveCount(1);
    await page.emulateMedia({ media: 'screen' });
    await expect(page.locator('#calc')).toHaveClass(/compact/);
  });

  test('a large design is drawn a screen at a time, in rows of one height', async ({ page }) => {
    const halves = (network: number, prefix: number, last: number): Record<string, object> => {
      if (prefix >= last) return {};
      const text = (value: number) => [value >>> 24, (value >>> 16) & 255, (value >>> 8) & 255, value & 255].join('.');
      const size = 2 ** (32 - prefix - 1);
      return {
        [`${text(network)}/${prefix + 1}`]: halves(network, prefix + 1, last),
        [`${text(network + size)}/${prefix + 1}`]: halves(network + size, prefix + 1, last),
      };
    };
    const base = 192 * 2 ** 24 + 168 * 2 ** 16 + 100 * 2 ** 8;
    await importDesign(
      page,
      JSON.stringify({
        config_version: '2',
        operating_mode: 'Standard',
        base_network: '192.168.100.0/22',
        subnets: { '192.168.100.0/22': halves(base, 22, 31) },
      }),
    );
    await expect(page.locator('#calc')).toHaveClass(/compact/);
    await expect(page.locator('#calc')).toHaveClass(/one-line/);

    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight / 2));
    await expect(page.locator('#calcbody tr.spacer')).toHaveCount(2);
    // Found and measured in one call: scrolling draws the rows again, and a row found before that is gone by the time it is measured
    const drawn = await page.evaluate(() => {
      const all = [...document.querySelectorAll<HTMLElement>('#calcbody tr:not(.spacer)')];
      return {
        count: all.length,
        heights: [...new Set(all.map(row => Math.round(row.getBoundingClientRect().height)))],
        clippedAddresses: all.filter(row => {
          const cell = row.querySelector('.row_address')!;
          return cell.scrollWidth > cell.clientWidth;
        }).length,
      };
    });
    expect(drawn.count).toBeLessThan(512);
    expect(drawn.heights).toHaveLength(1);
    expect(drawn.clippedAddresses).toBe(0);
    expect(await sidewaysScroll(page)).toBeLessThanOrEqual(0);

    // The rows on screen are drawn wherever the page is scrolled to
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(rows(page).last()).toHaveAttribute('aria-label', '192.168.103.254/31');
    await expect(rows(page).last()).toBeInViewport();
  });
});

test('a wide window has the table, not the list', async ({ page }) => {
  await page.goto('/');
  await page.locator('td.split').first().click();
  await expect(page.locator('#calc')).not.toHaveClass(/compact/);
  await expect(page.locator('td.join')).toHaveCount(1);
  await expect(page.locator('#calcbody .note input').first()).not.toHaveAttribute('placeholder');
});
