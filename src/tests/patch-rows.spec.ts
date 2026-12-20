import { test, expect, type Page } from '@playwright/test';
import { importDesign } from './open-design';

// Showing or hiding the additional columns, and changing the cloud mode, patch the rows already drawn
// instead of drawing them again. A patched row must be exactly the row a fresh render would draw.

/** 10.0.0.0/16 split into 32 /21s. Every third has a note, every fifth a colour, every seventh a VLAN. */
function design(extra: Record<string, object> = {}) {
  const subnets: Record<string, object> = {};
  const build = (first: number, prefix: number, into: Record<string, object>, leaf: { n: number }) => {
    const cidr = `10.0.${(first >> 8) & 255}.${first & 255}/${prefix}`;
    if (prefix === 21) {
      const node: Record<string, string> = {};
      if (leaf.n % 3 === 0) node._note = `net-${leaf.n}`;
      if (leaf.n % 5 === 0) node._color = '#8b3a3a';
      if (leaf.n % 7 === 0) node._vlan = String(leaf.n + 1);
      leaf.n++;
      into[cidr] = extra[cidr] ?? node;
      return;
    }
    const node: Record<string, object> = {};
    const half = 2 ** (32 - prefix - 1);
    build(first, prefix + 1, node, leaf);
    build(first + half, prefix + 1, node, leaf);
    into[cidr] = node;
  };
  build(0, 16, subnets, { n: 0 });
  return JSON.stringify({ config_version: '2', base_network: '10.0.0.0/16', subnets });
}

/** Marks every drawn row, so that a later check can tell kept rows from new ones. */
const markRows = (page: Page) =>
  page.evaluate(() => {
    for (const tr of document.querySelectorAll('#calcbody tr')) (tr as any).marker = true;
  });

const unmarkedRows = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('#calcbody tr')].filter(tr => !(tr as any).marker).map(tr => tr.getAttribute('aria-label')),
  );

/** The table as drawn, then as a render from nothing draws it. */
const drawnAndFresh = (page: Page) =>
  page.evaluate(async () => {
    const body = document.getElementById('calcbody') as HTMLElement;
    const drawn = body.innerHTML;
    body.innerHTML = '';
    // @ts-ignore served by the page
    (await import('/js/table.js')).renderTable();
    return [drawn, body.innerHTML];
  });

const clickById = (page: Page, id: string) => page.evaluate(id => (document.getElementById(id) as HTMLElement).click(), id);

test.describe('Patched rows', () => {
  test('showing and hiding the additional columns keeps every row and draws it exactly', async ({ page }) => {
    await importDesign(page, design());
    for (const step of ['show', 'hide', 'show']) {
      await markRows(page);
      await page.locator('#toggleColumns').click();
      expect(await unmarkedRows(page), step).toEqual([]);
      const [drawn, fresh] = await drawnAndFresh(page);
      expect(drawn, step).toBe(fresh);
    }
    await expect(page.locator('#ipHeader')).toBeVisible();
    await expect(page.locator('#calcbody td.row_vlan').first()).toBeVisible();
  });

  test('changing the cloud mode keeps every row and draws it exactly', async ({ page }) => {
    await importDesign(page, design());
    await page.locator('#toggleColumns').click();
    for (const mode of ['aws', 'gcp', 'oci', 'azure', 'standard']) {
      await markRows(page);
      await clickById(page, `dropdown_${mode}`);
      expect(await unmarkedRows(page), mode).toEqual([]);
      const [drawn, fresh] = await drawnAndFresh(page);
      expect(drawn, mode).toBe(fresh);
    }
  });

  test('a refused mode leaves the table as it was', async ({ page }) => {
    // The last /21 split down its lower half to a pair of /30s, which AWS does not allow
    const lowerHalves = (third: number, prefix: number): object =>
      prefix === 30
        ? {}
        : {
            [`10.0.${third}.0/${prefix + 1}`]: lowerHalves(third, prefix + 1),
            [`10.0.${third + (prefix < 24 ? 2 ** (23 - prefix) : 0)}.${prefix < 24 ? 0 : 2 ** (31 - prefix)}/${prefix + 1}`]: {},
          };
    await importDesign(page, design({ '10.0.248.0/21': lowerHalves(248, 21) }));
    await expect(page.locator('#calcbody tr[aria-label="10.0.248.0/30"]')).toHaveCount(1);
    const before = await page.locator('#calcbody').innerHTML();
    await markRows(page);
    await clickById(page, 'dropdown_aws');
    await expect(page.locator('#notifyModal')).toBeVisible();
    expect(await unmarkedRows(page)).toEqual([]);
    expect(await page.locator('#calcbody').innerHTML()).toBe(before);
    await expect(page.locator('#dropdown_standard')).toHaveClass(/active/);
  });

  test('a row being edited is drawn again from the design, as before', async ({ page }) => {
    await importDesign(page, design());
    await page.locator('#toggleColumns').click();
    const row = page.locator('#calcbody tr[aria-label="10.0.0.0/21"]');
    // Text that is not a VLAN ID is marked and not saved; the next render draws the saved VLAN
    await row.locator('td.row_vlan input').fill('abc');
    await row.locator('td.row_vlan input').blur();
    await expect(row.locator('td.row_vlan input')).toHaveClass(/is-invalid/);
    // Hidden columns have no cells, so showing them again draws the VLAN from the design
    await page.locator('#toggleColumns').click();
    await expect(row.locator('td.additional-column')).toHaveCount(0);
    await page.locator('#toggleColumns').click();
    await expect(row.locator('td.row_vlan input')).toHaveValue('1');
    await expect(row.locator('td.row_vlan input')).not.toHaveClass(/is-invalid/);
    await expect(row.locator('td.row_vlan input')).not.toHaveAttribute('title', /.+/);
    const [drawn, fresh] = await drawnAndFresh(page);
    expect(drawn).toBe(fresh);
  });

  test('IPv6 rows are patched when the columns are shown and hidden', async ({ page }) => {
    await page.goto('/ipv6');
    await page.getByRole('textbox', { name: 'Network Address' }).fill('2001:db8::');
    await page.getByLabel('Network Size').fill('48');
    await page.getByRole('button', { name: 'Go' }).click();
    // Split every row four times over: sixteen rows
    for (let round = 0; round < 4; round++) {
      await page.evaluate(() => {
        const cidrs = [...document.querySelectorAll('#calcbody td.split')].map(cell => (cell as HTMLElement).dataset['subnet']);
        for (const cidr of cidrs) (document.querySelector(`#calcbody td.split[data-subnet="${cidr}"]`) as HTMLElement).click();
      });
    }
    await expect(page.locator('#calcbody tr')).toHaveCount(16);
    for (const step of ['show', 'hide']) {
      await markRows(page);
      await page.locator('#toggleColumns').click();
      expect(await unmarkedRows(page), step).toEqual([]);
      const [drawn, fresh] = await drawnAndFresh(page);
      expect(drawn, step).toBe(fresh);
    }
  });
});
