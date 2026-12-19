import { test, expect, type Page } from '@playwright/test';

// The IPv6 calculator at /ipv6. The maths cases come from the RFCs the page names:
// RFC 4291 (the text forms an address may be written in), RFC 5952 (the one form to print)
// and RFC 4193 (unique local addresses).

/** Runs a function from the page's own IPv6 module, as the browser loaded it. */
function ipv6Module<Args extends unknown[], Result>(page: Page, body: (module: any, ...args: Args) => Result, ...args: Args) {
  return page.evaluate(
    async ([source, values]) => {
      // @ts-ignore served by the page
      const module = await import('/js/net/ipv6.js');
      return new Function('module', 'values', `return (${source})(module, ...values)`)(module, values);
    },
    [body.toString(), args] as const,
  ) as Promise<Result>;
}

async function go(page: Page, network: string, size: string) {
  await page.getByRole('textbox', { name: 'Network Address' }).fill(network);
  await page.getByLabel('Network Size').fill(size);
  await page.getByRole('button', { name: 'Go' }).click();
}

const addresses = (page: Page) => page.locator('#calcbody .row_address');

test.describe('IPv6 address text', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/ipv6');
  });

  test('prints the RFC 5952 form of every RFC 4291 way to write an address', async ({ page }) => {
    const cases: [string, string][] = [
      ['2001:0db8:0000:0000:0000:ff00:0042:8329', '2001:db8::ff00:42:8329'], // leading zeros go
      ['2001:DB8::1', '2001:db8::1'], // lower case
      ['2001:db8:0:0:1:0:0:1', '2001:db8::1:0:0:1'], // two equal runs: the first is shortened
      ['2001:0:0:1:0:0:0:1', '2001:0:0:1::1'], // the longest run is shortened
      ['2001:db8:0:1:1:1:1:1', '2001:db8:0:1:1:1:1:1'], // one zero group is never shortened
      ['0:0:0:0:0:0:0:0', '::'],
      ['0:0:0:0:0:0:0:1', '::1'],
      ['1:0:0:0:0:0:0:0', '1::'],
      ['1:2:3:4:5:6:7::', '1:2:3:4:5:6:7:0'], // "::" may stand for a single group when read
      ['::ffff:192.0.2.1', '::ffff:c000:201'], // dotted IPv4 tail
      ['64:ff9b::192.0.2.33', '64:ff9b::c000:221'],
    ];
    const printed = await ipv6Module(
      page,
      (m, inputs: string[]) =>
        inputs.map(text => {
          const parsed = m.parseIpv6(text);
          return parsed === null ? null : m.formatIpv6(parsed);
        }),
      cases.map(([input]) => input),
    );
    expect(printed).toEqual(cases.map(([, output]) => output));
  });

  test('printing then reading gives the same address back', async ({ page }) => {
    const mismatches = await ipv6Module(page, m => {
      const failed: string[] = [];
      // Every position and length of a run of zero groups, and of a run of ones
      for (let start = 0; start < 8; start++) {
        for (let length = 0; start + length <= 8; length++) {
          for (const fill of [0n, 0xffffn]) {
            let value = 0n;
            for (let group = 0; group < 8; group++) {
              const inRun = group >= start && group < start + length;
              value = (value << 16n) | (inRun ? fill : BigInt(group + 1));
            }
            const text = m.formatIpv6(value);
            if (m.parseIpv6(text) !== value || m.parseIpv6(m.expandIpv6(value)) !== value) failed.push(text);
          }
        }
      }
      return failed;
    });
    expect(mismatches).toEqual([]);
  });

  test('rejects text that is not an address', async ({ page }) => {
    const notAddresses = [
      '',
      ':',
      ':::',
      '1::2::3',
      '12345::',
      'g::',
      '1:2:3:4:5:6:7',
      '1:2:3:4:5:6:7:8:9',
      '1:2:3:4:5:6:7::8',
      ':1',
      '1:',
      'fe80::1%eth0',
      '::1.2.3',
      '1.2.3.4::',
      '::256.0.0.1',
      '::01.2.3.4',
      '10.0.0.0',
      ' ::1',
      '::1 ',
      '2001:db8::/32',
    ];
    const accepted = await ipv6Module(page, (m, inputs: string[]) => inputs.filter(text => m.parseIpv6(text) !== null), notAddresses);
    expect(accepted).toEqual([]);
  });

  test('names the special-purpose blocks', async ({ page }) => {
    const cases: [string, number, string][] = [
      ['fc00::', 7, 'Unique local'], // RFC 4193
      ['fd12:3456:789a::', 48, 'Unique local'],
      ['fc00::', 6, 'Mixed'], // only half of it is unique local
      ['fe80::', 10, 'Link-local'],
      ['fe80::', 64, 'Link-local'],
      ['ff02::', 16, 'Multicast'],
      ['2001:db8::', 32, 'Documentation'], // RFC 3849
      ['2001:db8:abcd::', 48, 'Documentation'],
      ['2001:db8::', 31, 'Mixed'],
      ['3fff::', 20, 'Documentation'], // RFC 9637
      ['2001:2::', 48, 'Benchmarking'], // RFC 5180
      ['2002::', 16, '6to4'],
      ['64:ff9b::', 96, 'NAT64'],
      ['::ffff:0:0', 96, 'IPv4-mapped'],
      ['::1', 128, 'Loopback'],
      ['::', 128, 'Unspecified'],
      ['2600::', 12, 'Global'],
      ['2a00:1450::', 32, 'Global'],
      ['4000::', 3, 'Reserved'],
      ['::', 0, 'Mixed'],
    ];
    const labels = await ipv6Module(
      page,
      (m, blocks: [string, number][]) => blocks.map(([network, prefix]) => m.ipv6.facts(network, prefix, 'Standard').typeLabel),
      cases.map(([network, prefix]): [string, number] => [network, prefix]),
    );
    expect(labels).toEqual(cases.map(([, , label]) => label));
  });

  test('splits, contains and moves networks', async ({ page }) => {
    const result = await ipv6Module(page, m => ({
      split48: m.ipv6.split('2001:db8::', 48),
      split63: m.ipv6.split('2001:db8:0:2::', 63),
      split127: m.ipv6.split('2001:db8::', 127),
      network: m.ipv6.networkOf('2001:db8:abcd:1234:5678::1', 56),
      inside: m.ipv6.contains('2001:db8::/48', '2001:db8:0:ff00::/56'),
      outside: m.ipv6.contains('2001:db8::/48', '2001:db8:1::/56'),
      wider: m.ipv6.contains('2001:db8::/56', '2001:db8::/48'),
      moved: m.ipv6.rebase('2001:db8:0:ff00::/56', '2001:db8::/48', 'fd00:1:2::/48'),
      order: ['ff00::', '2001:db8::', '::1', 'fe80::'].sort(m.ipv6.compare),
    }));
    expect(result).toEqual({
      split48: ['2001:db8::/49', '2001:db8:0:8000::/49'],
      split63: ['2001:db8:0:2::/64', '2001:db8:0:3::/64'],
      split127: ['2001:db8::/128', '2001:db8::1/128'],
      network: '2001:db8:abcd:1200::',
      inside: true,
      outside: false,
      wider: false,
      moved: 'fd00:1:2:ff00::/56',
      order: ['::1', '2001:db8::', 'fe80::', 'ff00::'],
    });
  });

  test('counts /64 networks and addresses', async ({ page }) => {
    const facts = await ipv6Module(page, m =>
      [32, 48, 56, 64, 65, 100, 128].map(prefix => {
        const { usable, hosts, range, mask } = m.ipv6.facts('2001:db8::', prefix, 'Standard');
        return [prefix, usable, hosts, range, mask];
      }),
    );
    const expanded = '2001:0db8:0000:0000:0000:0000:0000:0000';
    expect(facts).toEqual([
      [32, '4,294,967,296', '2^96', '2001:db8:: - 2001:db8:ffff:ffff:ffff:ffff:ffff:ffff', expanded],
      [48, '65,536', '2^80', '2001:db8:: - 2001:db8:0:ffff:ffff:ffff:ffff:ffff', expanded],
      [56, '256', '2^72', '2001:db8:: - 2001:db8:0:ff:ffff:ffff:ffff:ffff', expanded],
      [64, '1', '2^64', '2001:db8:: - 2001:db8::ffff:ffff:ffff:ffff', expanded],
      [65, 'Part of a /64', '2^63', '2001:db8:: - 2001:db8::7fff:ffff:ffff:ffff', expanded],
      [100, 'Part of a /64', '268,435,456', '2001:db8:: - 2001:db8::fff:ffff', expanded],
      [128, 'Part of a /64', '1', '2001:db8::', expanded],
    ]);
  });
});

test.describe('IPv6 calculator page', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/ipv6');
  });

  test('has its own address, title and banner colour', async ({ page }) => {
    // The name is the same on both pages. The tab title, banner colour and switch say which family this is.
    await expect(page).toHaveTitle('Visual Subnet Calculator - Fork (IPv6)');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Visual Subnet Calculator - Fork');
    await expect(page.getByRole('navigation', { name: 'Address family' }).getByRole('link', { name: 'IPv6' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    const ipv6Colour = await page.locator('.family-banner').evaluate(banner => getComputedStyle(banner).backgroundColor);

    await page.getByRole('navigation', { name: 'Address family' }).getByRole('link', { name: 'IPv4' }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page).toHaveTitle('Visual Subnet Calculator - Fork');
    await expect(page.getByRole('navigation', { name: 'Address family' }).getByRole('link', { name: 'IPv4' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    const ipv4Colour = await page.locator('.family-banner').evaluate(banner => getComputedStyle(banner).backgroundColor);
    expect(ipv4Colour).not.toBe(ipv6Colour);

    await page.getByRole('navigation', { name: 'Address family' }).getByRole('link', { name: 'IPv6' }).click();
    await expect(page).toHaveURL(/\/ipv6$/);
  });

  test('starts on the documentation prefix with IPv6 columns', async ({ page }) => {
    await expect(addresses(page)).toHaveText(['2001:db8::/48']);
    await expect(page.locator('#useableHeader')).toHaveText('/64 Networks');
    await expect(page.locator('#hostsHeader')).toHaveText('Addresses');
    await expect(page.locator('#calcbody .row_range')).toHaveText('2001:db8:: - 2001:db8:0:ffff:ffff:ffff:ffff:ffff');
    await expect(page.locator('#calcbody .row_usable')).toHaveText('65,536');
    await expect(page.locator('#calcbody .row_hosts')).toHaveText('2^80');

    await page.locator('#toggleColumns').click();
    await expect(page.locator('#maskHeader')).toHaveText('Expanded');
    await expect(page.locator('#calcbody .row_mask')).toHaveText('2001:0db8:0000:0000:0000:0000:0000:0000');
    await expect(page.locator('#calcbody .row_type')).toHaveText('Documentation');
  });

  test('hides the tools that only have IPv4 rules', async ({ page }) => {
    await expect(page.getByText('Auto-Allocation Helper')).toBeHidden();
    await page.getByRole('button', { name: 'Tools' }).click();
    await expect(page.getByRole('link', { name: 'Import / Export' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Mode - AWS' })).toBeHidden();
  });

  test('splits and joins', async ({ page }) => {
    await page.getByRole('cell', { name: '2001:db8::/48 Split' }).click();
    await page.getByRole('cell', { name: '2001:db8:0:8000::/49 Split' }).click();
    await expect(addresses(page)).toHaveText(['2001:db8::/49', '2001:db8:0:8000::/50', '2001:db8:0:c000::/50']);

    await page.getByRole('cell', { name: '2001:db8:0:8000::/49 Join' }).click();
    await expect(addresses(page)).toHaveText(['2001:db8::/49', '2001:db8:0:8000::/49']);
    await page.getByRole('cell', { name: '2001:db8::/48 Join' }).click();
    await expect(addresses(page)).toHaveText(['2001:db8::/48']);
  });

  test('Back undoes a split', async ({ page }) => {
    await page.getByRole('cell', { name: '2001:db8::/48 Split' }).click();
    await expect(addresses(page)).toHaveCount(2);
    await page.goBack();
    await expect(addresses(page)).toHaveText(['2001:db8::/48']);
    await expect(page).toHaveURL(/\/ipv6$/);
  });

  test('accepts any way of writing the network and shows the short form', async ({ page }) => {
    await go(page, '2001:0DB8:00AB:0000:0000:0000:0000:0000', '56');
    await expect(page.locator('#notifyModal')).toBeHidden();
    await expect(page.getByRole('textbox', { name: 'Network Address' })).toHaveValue('2001:db8:ab::');
    await expect(addresses(page)).toHaveText(['2001:db8:ab::/56']);
  });

  test('moves an address with host bits to its network, and says so', async ({ page }) => {
    await go(page, '2001:db8:0:1234::1', '56');
    await expect(page.locator('#notifyModal')).toBeVisible();
    await expect(page.locator('#notifyModalDescription')).toContainText('2001:db8:0:1234::1 -> 2001:db8:0:1200::');
    await expect(page.getByRole('textbox', { name: 'Network Address' })).toHaveValue('2001:db8:0:1200::');
  });

  test('refuses an address or size that is not IPv6', async ({ page }) => {
    await go(page, '10.0.0.0', '48');
    await expect(page.locator('#notifyModalDescription')).toHaveText('Please correct the errors in the form!');
    await page.locator('#notifyModal').getByRole('button', { name: 'Close' }).first().click();
    await expect(page.getByRole('tooltip')).toHaveText('Must be a valid IPv6 Address');
    await expect(addresses(page)).toHaveText(['2001:db8::/48']);

    await go(page, '2001:db8::', '129');
    await expect(page.locator('#notifyModalDescription')).toHaveText('Please correct the errors in the form!');
    await expect(addresses(page)).toHaveText(['2001:db8::/48']);
  });

  test('stops splitting at /128', async ({ page }) => {
    await go(page, '2001:db8::', '127');
    await page.getByRole('cell', { name: '2001:db8::/127 Split' }).click();
    await expect(addresses(page)).toHaveText(['2001:db8::/128', '2001:db8::1/128']);
    await expect(page.locator('#calcbody .row_range').first()).toHaveText('2001:db8::');

    await page.getByRole('cell', { name: '2001:db8::1/128 Split' }).click();
    await expect(page.locator('#notifyModalDescription')).toContainText('The minimum size for an IPv6 subnet is /128.');
  });

  test('exports a design and imports it again, notes included', async ({ page }) => {
    await page.getByRole('cell', { name: '2001:db8::/48 Split' }).click();
    const note = page.locator('#calcbody .note input').nth(1);
    await note.fill('servers');
    await note.blur();

    await page.getByRole('button', { name: 'Tools' }).click();
    await page.getByRole('link', { name: 'Import / Export' }).click();
    const exported = await page.locator('#importExportArea').inputValue();
    expect(JSON.parse(exported)).toEqual({
      config_version: '2',
      base_network: '2001:db8::/48',
      subnets: { '2001:db8::/48': { '2001:db8::/49': {}, '2001:db8:0:8000::/49': { _note: 'servers' } } },
    });

    // The same design written the long way, and out of order, comes back in the short form and in order
    const longhand = {
      config_version: '2',
      base_network: '2001:db8::/48',
      subnets: { '2001:db8::/48': { '2001:db8:0:8000::/49': { _note: 'servers' }, '2001:db8::/49': { _note: 'clients' } } },
    };
    await page.locator('#importExportArea').fill(JSON.stringify(longhand));
    await page.locator('#importBtn').click();
    await expect(addresses(page)).toHaveText(['2001:db8::/49', '2001:db8:0:8000::/49']);
    await expect(page.locator('#calcbody .note input').first()).toHaveValue('clients');
  });

  test('an imported design written the long way can still be split and joined', async ({ page }) => {
    await page.getByRole('button', { name: 'Tools' }).click();
    await page.getByRole('link', { name: 'Import / Export' }).click();
    const design = {
      config_version: '2',
      base_network: '2001:0DB8:0000::/48',
      subnets: { '2001:0db8::/48': { '2001:DB8:0:0::/49': {}, '2001:db8:0:8000:0:0:0:0/49': { _note: 'far' } } },
    };
    await page.locator('#importExportArea').fill(JSON.stringify(design));
    await page.locator('#importBtn').click();
    await expect(addresses(page)).toHaveText(['2001:db8::/49', '2001:db8:0:8000::/49']);
    await page.getByRole('cell', { name: '2001:db8::/48 Join' }).click();
    await expect(addresses(page)).toHaveText(['2001:db8::/48']);
  });

  test('refuses a design that names the same subnet twice in different spellings', async ({ page }) => {
    await page.getByRole('button', { name: 'Tools' }).click();
    await page.getByRole('link', { name: 'Import / Export' }).click();
    const design = {
      config_version: '2',
      base_network: '2001:db8::/48',
      subnets: { '2001:db8::/48': { '2001:db8::/49': {}, '2001:DB8::/49': {} } },
    };
    await page.locator('#importExportArea').fill(JSON.stringify(design));
    await page.locator('#importBtn').click();
    await expect(page.locator('#notifyModalDescription')).toContainText('nothing was imported');
    await expect(addresses(page)).toHaveText(['2001:db8::/48']);
  });

  test('the arrow keys reach the Tools items that are shown', async ({ page }) => {
    await page.getByRole('button', { name: 'Tools' }).focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('link', { name: 'Import / Export' })).toBeFocused();
  });

  test('Copy Table copies the network in the table, whatever has been typed since', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'reading the clipboard needs a permission only Chromium grants');
    await page.getByRole('textbox', { name: 'Network Address' }).fill('not an address');
    await page.locator('#copyTable').click();
    await expect(page.locator('#copyTable')).toContainText('Copied');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('2001:db8::/48');
  });

  test('says where to take an IPv4 design, and leaves the page alone', async ({ page }) => {
    await page.getByRole('button', { name: 'Tools' }).click();
    await page.getByRole('link', { name: 'Import / Export' }).click();
    await page
      .locator('#importExportArea')
      .fill(JSON.stringify({ config_version: '2', base_network: '10.0.0.0/16', subnets: { '10.0.0.0/16': {} } }));
    await page.locator('#importBtn').click();
    await expect(page.locator('#notifyModalDescription')).toContainText('That is an IPv4 design.');
    await expect(addresses(page)).toHaveText(['2001:db8::/48']);
  });

  test('mirrors a design onto the next block', async ({ page }) => {
    await page.getByRole('cell', { name: '2001:db8::/48 Split' }).click();
    await page.locator('#generateMirror').click();
    await expect(page.locator('#sourceNetworkDisplay')).toHaveText('2001:db8::/48');
    await expect(page.locator('#mirrorNetwork')).toHaveValue('2001:db8:1::');
    await expect(page.locator('#confirmMirror')).toBeEnabled();

    await page.locator('#mirrorNetwork').fill('2001:db8:1::1');
    await expect(page.locator('#mirrorSizeHint')).toHaveText('Network must be aligned to /48 boundary');
    await expect(page.locator('#confirmMirror')).toBeDisabled();

    await page.locator('#mirrorNetwork').fill('fd00:aa:bb::');
    await page.locator('#confirmMirror').click();
    await expect(addresses(page)).toHaveText(['fd00:aa:bb::/49', 'fd00:aa:bb:8000::/49']);
    await expect(page.getByRole('textbox', { name: 'Network Address' })).toHaveValue('fd00:aa:bb::');
  });

  test('keeps the layout when only the network changes', async ({ page }) => {
    await page.getByRole('cell', { name: '2001:db8::/48 Split' }).click();
    await go(page, 'fd12:3456:789a::', '48');
    await expect(addresses(page)).toHaveText(['fd12:3456:789a::/49', 'fd12:3456:789a:8000::/49']);
  });
});

test('the IPv4 page says where to take an IPv6 design', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Tools' }).click();
  await page.getByRole('link', { name: 'Import / Export' }).click();
  await page
    .locator('#importExportArea')
    .fill(JSON.stringify({ config_version: '2', base_network: '2001:db8::/48', subnets: { '2001:db8::/48': {} } }));
  await page.locator('#importBtn').click();
  await expect(page.locator('#notifyModalDescription')).toContainText('That is an IPv6 design.');
  await expect(page.locator('#calcbody .row_address')).toHaveText(['10.0.0.0/16']);
});
