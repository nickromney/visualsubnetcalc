import { expect, test, type Page } from '@playwright/test';
import { importDesign } from './open-design';

// What the page takes for granted about a design, and the inputs that once broke it.
// formal/invariants.dfy proves the same things about a model of the code.

const rows = (page: Page) => page.evaluate(() => [...document.querySelectorAll('#calcbody tr')].map(row => row.getAttribute('aria-label')));

const tree = (page: Page) =>
  page.evaluate(async () => {
    // @ts-ignore served by the page
    return JSON.stringify((await import('/js/state.js')).app.tree);
  });

async function allocate(page: Page, network: string, size: string, requests: string, alignTo = '') {
  // The allocation panel is closed until it is asked for, so its fields are set directly
  await page.evaluate(
    values => {
      for (const [id, value] of Object.entries(values)) (document.getElementById(id) as HTMLInputElement).value = value;
      document.getElementById('btn_auto_allocate')?.click();
    },
    { network, netsize: size, subnetRequests: requests, futureSubnetSize: alignTo },
  );
  await page.waitForTimeout(300);
  return page.locator('#allocation_results').innerText();
}

test.describe('Auto-allocation keeps its promises', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
  });

  test('an alignment size finer than a request does not put it off its own boundary', async ({ page }) => {
    const results = await allocate(page, '10.0.0.0', '16', 'a /24\nb /20', '/24');
    expect(results).toContain('b: 10.0.16.0/20');
    expect(results).not.toContain('10.0.1.0/20');
    expect(await rows(page)).toContain('10.0.16.0/20');
  });

  test('a request that does not fit at the top of the address space is refused, not placed at 0.0.0.0', async ({ page }) => {
    const results = await allocate(page, '255.255.255.0', '24', 'a /25\nb /24');
    expect(results).toContain('Not enough space for b /24');
    expect(results).not.toContain('0.0.0.0');
  });

  test('a request larger than the network leaves no spare blocks outside it', async ({ page }) => {
    const results = await allocate(page, '10.0.1.0', '24', 'big /16');
    expect(results).toContain('Not enough space for big /16');
    expect(results).not.toContain('(spare)');
    await expect(page.locator('#calcbody .note input')).toHaveValue('');
  });

  test('every block of a plan is aligned, inside the base and follows the one before', async ({ page }) => {
    const broken = await page.evaluate(async () => {
      // @ts-ignore served by the page
      const [{ planAllocation }, { readIpv4, blockSize }] = await Promise.all([import('/js/allocate.js'), import('/js/net/ipv4.js')]);
      const found: string[] = [];
      const sizes = [26, 27, 28, 30, 32];
      const options = [null, 27, 29, 31].flatMap(alignTo =>
        [null, 28, 24].flatMap(padding => [false, true].map(alignLargeOnly => ({ alignTo, padding, alignLargeOnly }))),
      );
      for (const base of ['10.0.0.0/24', '10.0.0.96/27', '255.255.255.0/24', '255.255.255.192/26']) {
        const [network = '', prefix = ''] = base.split('/');
        const first = readIpv4(network);
        const end = first + blockSize(Number(prefix));
        for (const a of sizes) {
          for (const b of sizes) {
            for (const c of sizes) {
              for (const option of options) {
                const requests = [a, b, c].map((size, index) => ({ name: `r${index}`, size }));
                const plan = planAllocation(base, requests, option);
                let next = first;
                for (const block of plan.allocations) {
                  const start = readIpv4(block.network);
                  const ok = start === next && start % blockSize(block.size) === 0 && start + blockSize(block.size) <= end;
                  if (!ok) found.push(`${base} ${a},${b},${c} ${JSON.stringify(option)}: ${block.cidr}`);
                  next = start + blockSize(block.size);
                }
                const placed = plan.allocations.filter((block: { name: string }) => block.name !== '(spare)').length;
                if (placed + plan.errors.length !== requests.length) found.push(`${base} ${a},${b},${c}: a request went missing`);
              }
            }
          }
        }
      }
      return found.slice(0, 5);
    });
    expect(broken).toEqual([]);
  });
});

test.describe('Import refuses a design the page could not have made', () => {
  const design = (subnets: object, extra: object = {}) =>
    JSON.stringify({ config_version: '2', base_network: Object.keys(subnets)[0], ...extra, subnets });

  for (const [name, text] of [
    ['a subnet outside its parent', design({ '10.0.0.0/24': { '192.168.0.0/16': {} } })],
    ['a base network with host bits', design({ '10.0.0.5/24': {} })],
    ['a subnet with one half', design({ '10.0.0.0/24': { '10.0.0.0/25': {} } })],
    ['a subnet with three parts', design({ '10.0.0.0/24': { '10.0.0.0/25': {}, '10.0.0.0/26': {}, '10.0.0.128/25': {} } })],
    ['a /32 that is split', design({ '10.0.0.0/32': { '10.0.0.0/32': {} } })],
    [
      'subnets smaller than its cloud mode allows',
      design({ '10.9.0.0/29': { '10.9.0.0/30': {}, '10.9.0.4/30': {} } }, { operating_mode: 'AWS' }),
    ],
  ] as const) {
    test(name, async ({ page }) => {
      await importDesign(page, text);
      await expect(page.locator('#notifyModalDescription')).toContainText('nothing was imported');
      // The design that was there stays, with its mode
      expect(await tree(page)).toBe('{"10.0.0.0/16":{}}');
      expect(await rows(page)).toEqual(['10.0.0.0/16']);
      await expect(page.locator('#dropdown_standard')).toHaveClass(/active/);
    });
  }

  test('a design of halves is still imported', async ({ page }) => {
    await importDesign(page, design({ '10.0.0.0/24': { '10.0.0.128/25': { _note: 'b' }, '10.0.0.0/25': {} } }));
    expect(await rows(page)).toEqual(['10.0.0.0/25', '10.0.0.128/25']);
  });
});

test.describe('The page and the design stay in step', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
  });

  test('leaving a note unchanged after Back keeps Forward', async ({ page }) => {
    // Colour first and note second: the order that once changed when the design came back from history
    await page.click('#colors_word_open');
    await page.click('#palette_picker_1');
    await page.click('#calcbody tr td.row_range');
    await page.locator('#calcbody .note input').fill('web');
    await page.locator('#calcbody .note input').blur();
    await page.click('#calcbody td.split');
    await expect(page.locator('#calcbody tr')).toHaveCount(2);

    await page.goBack();
    await expect(page.locator('#calcbody tr')).toHaveCount(1);
    await page.locator('#calcbody .note input').focus();
    await page.locator('#calcbody .note input').blur();
    await page.waitForTimeout(200);

    await page.goForward();
    await expect(page.locator('#calcbody tr')).toHaveCount(2);
  });

  test('a note, colour and VLAN are stored in one order whichever is set first', async ({ page }) => {
    const text = await page.evaluate(async () => {
      // @ts-ignore served by the page
      const { setProperty } = await import('/js/design.js');
      const design = { '10.0.0.0/24': {} };
      setProperty(design, '10.0.0.0/24', 'vlan', '7');
      setProperty(design, '10.0.0.0/24', 'color', '#ffadad');
      setProperty(design, '10.0.0.0/24', 'note', 'n');
      return JSON.stringify(design);
    });
    expect(text).toBe('{"10.0.0.0/24":{"_note":"n","_color":"#ffadad","_vlan":"7"}}');
  });

  test('Analyze goes by the design, not by a size typed and never applied', async ({ page }) => {
    for (const typed of ['25', '']) {
      await page.fill('#netsize', typed);
      await page.evaluate(() => document.getElementById('btn_validate_alignment')?.click());
      await expect(page.locator('#allocation_results')).toContainText('65536 addresses (100.0%)');
      await expect(page.locator('#allocation_results')).toContainText('Total Available: 0 addresses');
    }
  });
});

test.describe('On a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('a row kept from another design shows how deep it is in this one', async ({ page }) => {
    const halves = { '10.0.0.0/24': {}, '10.0.1.0/24': {} };
    await importDesign(page, JSON.stringify({ config_version: '2', base_network: '10.0.0.0/23', subnets: { '10.0.0.0/23': halves } }));
    await expect(page.locator('#calcbody tr')).toHaveCount(2);
    // A second import on the same page, so that the rows already drawn are kept
    await page.evaluate(
      text => {
        (document.getElementById('importExportArea') as HTMLTextAreaElement).value = text;
        document.getElementById('importBtn')?.click();
      },
      JSON.stringify({
        config_version: '2',
        base_network: '10.0.0.0/22',
        subnets: { '10.0.0.0/22': { '10.0.0.0/23': halves, '10.0.2.0/23': {} } },
      }),
    );
    await expect(page.locator('#calcbody tr')).toHaveCount(3);
    const depths = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('#calcbody tr')].map(row => row.style.getPropertyValue('--depth').trim()),
    );
    expect(depths).toEqual(['2', '2', '1']);
  });
});
