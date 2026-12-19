import { test, expect, type Page } from '@playwright/test';
import { importDesign } from './open-design';

// A design with more than 400 rows is drawn a window at a time: the rows near the screen, with an empty
// row above and below standing in for the rest. Everything that works on the whole design (copying, the
// mirror, Escape, printing) must still see every row, and column widths must not move as the window does.

/** 10.0.0.0/16 split evenly into 2^depth subnets. Every third has a note. */
function design(depth: number) {
  const subnets: Record<string, object> = {};
  let leaf = 0;
  const build = (first: number, prefix: number, into: Record<string, object>) => {
    const cidr = `10.0.${(first >> 8) & 255}.${first & 255}/${prefix}`;
    if (prefix === 16 + depth) {
      into[cidr] = leaf % 3 === 0 ? { _note: `net-${leaf}` } : {};
      leaf++;
      return;
    }
    const node: Record<string, object> = {};
    build(first, prefix + 1, node);
    build(first + 2 ** (32 - prefix - 1), prefix + 1, node);
    into[cidr] = node;
  };
  build(0, 16, subnets);
  return JSON.stringify({ config_version: '2', base_network: '10.0.0.0/16', subnets });
}

const rows = (page: Page) => page.locator('#calcbody tr:not(.spacer)');
const row = (page: Page, cidr: string) => page.locator(`#calcbody tr[aria-label="${cidr}"]`);

/** Scrolls so that the row with this many rows before it is in the middle of the screen, and waits for it to be drawn. */
async function scrollToRow(page: Page, index: number, cidr: string) {
  await page.evaluate(index => {
    const body = document.getElementById('calcbody') as HTMLElement;
    const pitch = (body.querySelector('tr:not(.spacer)') as HTMLElement).getBoundingClientRect().height;
    window.scrollTo({
      top: window.scrollY + body.getBoundingClientRect().top + index * pitch - window.innerHeight / 2,
      behavior: 'instant',
    });
  }, index);
  await expect(row(page, cidr)).toBeVisible();
}

/** What Copy Table would put on the clipboard, as lines of cells. */
async function copiedTable(page: Page): Promise<string[][]> {
  await page.evaluate(() => {
    (window as any).copiedText = undefined;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        write: async (items: ClipboardItem[]) => {
          (window as any).copiedText = await (await items[0]!.getType('text/plain')).text();
        },
        writeText: async (text: string) => {
          (window as any).copiedText = text;
        },
      },
    });
    (document.getElementById('copyTable') as HTMLElement).click();
  });
  await page.waitForFunction(() => (window as any).copiedText !== undefined);
  return (await page.evaluate(() => (window as any).copiedText as string)).split('\n').map(line => line.split('\t'));
}

test.describe('Large tables', () => {
  test('with Split and Join hidden the table still fills its width, at the top and further down', async ({ page }) => {
    await importDesign(page, design(10));
    await page.locator('#toggleSplitJoin').click();
    const gap = () =>
      page.evaluate(() => {
        const table = document.getElementById('calc') as HTMLElement;
        const cells = [...(document.querySelector('#calcbody tr:not(.spacer)') as HTMLTableRowElement).cells].filter(
          cell => cell.offsetWidth > 0,
        );
        return Math.round(table.getBoundingClientRect().right - (cells.at(-1) as HTMLElement).getBoundingClientRect().right);
      });
    expect(await gap()).toBeLessThan(3);
    await scrollToRow(page, 500, '10.0.125.0/26');
    await expect(page.locator('#calcbody tr.spacer')).toHaveCount(2);
    expect(await gap()).toBeLessThan(3);
  });

  test('a small design draws every row', async ({ page }) => {
    await importDesign(page, design(8));
    await expect(rows(page)).toHaveCount(256);
    await expect(page.locator('#calcbody tr.spacer')).toHaveCount(0);
    await expect(page.locator('#calc')).not.toHaveClass(/one-line/);
  });

  test('a large design draws the rows near the screen and leaves room for the rest', async ({ page }) => {
    await importDesign(page, design(10));
    const drawn = await rows(page).count();
    expect(drawn).toBeGreaterThan(40);
    expect(drawn).toBeLessThan(200);
    await expect(row(page, '10.0.0.0/26')).toBeVisible();

    // The table is as tall as 1,024 rows
    const { height, pitch } = await page.evaluate(() => ({
      height: (document.getElementById('calcbody') as HTMLElement).getBoundingClientRect().height,
      pitch: (document.querySelector('#calcbody tr:not(.spacer)') as HTMLElement).getBoundingClientRect().height,
    }));
    expect(Math.abs(height - 1024 * pitch)).toBeLessThan(pitch);

    const widths = () => page.evaluate(() => [...document.querySelectorAll('#calc thead th')].map(th => th.getBoundingClientRect().width));
    const atTop = await widths();

    await scrollToRow(page, 1023, '10.0.255.192/26');
    await expect(row(page, '10.0.0.0/26')).toHaveCount(0);
    expect(await rows(page).count()).toBeLessThan(200);
    // The last row ends the table
    const gap = await page.evaluate(() => {
      const body = (document.getElementById('calcbody') as HTMLElement).getBoundingClientRect();
      const last = (document.querySelector('#calcbody tr[aria-label="10.0.255.192/26"]') as HTMLElement).getBoundingClientRect();
      return Math.abs(body.bottom - last.bottom);
    });
    expect(gap).toBeLessThan(2);
    expect(await widths()).toEqual(atTop);
  });

  test('a Join cell that starts above the drawn rows is carried down to them and still joins', async ({ page }) => {
    await importDesign(page, design(10));
    await scrollToRow(page, 600, '10.0.150.0/26');
    // Every drawn row is covered by ten Join columns, whichever rows are drawn
    const covered = await page.evaluate(() => {
      const drawn = [...document.querySelectorAll<HTMLTableRowElement>('#calcbody tr:not(.spacer)')];
      const perRow = drawn.map(() => 0);
      drawn.forEach((tr, index) => {
        for (const cell of tr.querySelectorAll<HTMLTableCellElement>('td.join')) {
          for (let down = 0; down < cell.rowSpan; down++) perRow[index + down]!++;
        }
      });
      return [...new Set(perRow)];
    });
    expect(covered).toEqual([10]);

    // 10.0.128.0/17 starts on row 512, far above
    await expect(row(page, '10.0.128.0/26')).toHaveCount(0);
    await page.locator('#calcbody td.join.carried[data-subnet="10.0.128.0/17"]').click();
    const leaves = await page.evaluate(() => {
      const count = (node: Record<string, unknown>): number => {
        const children = Object.entries(node).filter(([key]) => !key.startsWith('_'));
        return children.length === 0 ? 1 : children.reduce((sum, [, child]) => sum + count(child as Record<string, unknown>), 0);
      };
      return count((history.state as { subnets: Record<string, unknown> }).subnets);
    });
    expect(leaves).toBe(513);
  });

  test('Copy Table copies every row, with a note still being typed', async ({ page }) => {
    await importDesign(page, design(10));
    await row(page, '10.0.0.64/26').locator('td.note input').fill('typed');
    const lines = await copiedTable(page);
    // Headings, the parent network and 1,024 subnets
    expect(lines).toHaveLength(1026);
    expect(lines[2]).toEqual([
      '10.0.0.0/26',
      '10.0.0.0',
      '/26',
      '255.255.255.192',
      'RFC1918',
      '10.0.0.0 - 10.0.0.63',
      '10.0.0.1 - 10.0.0.62',
      '62',
      'net-0',
      '',
    ]);
    expect(lines[3]![8]).toBe('typed');
    expect(lines[1025]).toEqual([
      '10.0.255.192/26',
      '10.0.255.192',
      '/26',
      '255.255.255.192',
      'RFC1918',
      '10.0.255.192 - 10.0.255.255',
      '10.0.255.193 - 10.0.255.254',
      '62',
      'net-1023',
      '',
    ]);
  });

  test('a note typed before scrolling away is saved and is there on the way back', async ({ page }) => {
    await importDesign(page, design(10));
    const field = row(page, '10.0.0.64/26').locator('td.note input');
    await field.click();
    await field.pressSequentially('kept');
    // Firefox brings the cursor into view a moment after a key press, which would undo a scroll made at once
    await page.waitForTimeout(300);
    await scrollToRow(page, 900, '10.0.225.0/26');
    await expect(field).toHaveCount(0);
    const saved = await page.evaluate(() => JSON.stringify(history.state));
    expect(saved).toContain('"10.0.0.64/26":{"_note":"kept"}');
    await scrollToRow(page, 1, '10.0.0.64/26');
    await expect(field).toHaveValue('kept');
  });

  test('a note being typed stays in its field, with the cursor, while its row is on screen', async ({ page }) => {
    await importDesign(page, design(10));
    await scrollToRow(page, 300, '10.0.75.0/26');
    const field = row(page, '10.0.75.0/26').locator('td.note input');
    await field.click();
    await field.pressSequentially('abc');
    // Far enough to draw other rows, not so far that this one goes
    await page.mouse.wheel(0, 1200);
    await expect(row(page, '10.0.84.0/26')).toBeVisible();
    await expect(field).toBeFocused();
    await field.pressSequentially('def');
    await expect(field).toHaveValue('net-300abcdef');
  });

  test('Escape with no row chosen joins the last subnets of the table, drawn or not', async ({ page }) => {
    await importDesign(page, design(10));
    await expect(row(page, '10.0.255.192/26')).toHaveCount(0);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Escape');
    const state = await page.evaluate(() => JSON.stringify(history.state));
    expect(state).toContain('"10.0.255.128/25"');
    expect(state).not.toContain('10.0.255.128/26');
    expect(state).not.toContain('10.0.255.192/26');
  });

  test('printing draws every row, and the window comes back afterwards', async ({ page }) => {
    await importDesign(page, design(10));
    await page.emulateMedia({ media: 'print' });
    await expect(rows(page)).toHaveCount(1024);
    await expect(page.locator('#calcbody tr.spacer')).toHaveCount(0);
    await page.emulateMedia({ media: 'screen' });
    await expect.poll(() => rows(page).count()).toBeLessThan(200);
  });

  test('the mode and the additional columns reach rows drawn later', async ({ page }) => {
    await importDesign(page, design(10));
    await page.locator('#toggleColumns').click();
    await page.evaluate(() => (document.getElementById('dropdown_aws') as HTMLElement).click());
    await scrollToRow(page, 700, '10.0.175.0/26');
    const far = row(page, '10.0.175.0/26');
    await expect(far.locator('td.row_mask')).toHaveText('255.255.255.192');
    await expect(far.locator('td.row_hosts')).toHaveText('59');
  });
});

test.describe('Column widths', () => {
  test('hidden columns have no cells, and showing them draws them', async ({ page }) => {
    await importDesign(page, design(3));
    await expect(page.locator('#calcbody td.additional-column')).toHaveCount(0);
    await page.locator('#toggleColumns').click();
    await expect(page.locator('#calcbody td.additional-column')).toHaveCount(40);
    await expect(row(page, '10.0.32.0/19').locator('td.row_mask')).toHaveText('255.255.224.0');
    await page.locator('#toggleColumns').click();
    await expect(page.locator('#calcbody td.additional-column')).toHaveCount(0);
  });

  for (const width of [1920, 1280]) {
    test(`the table fits a ${width}px window with the additional columns showing`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await importDesign(page, design(6));
      await page.locator('#toggleColumns').click();
      const { table, room } = await page.evaluate(() => ({
        table: (document.getElementById('calc') as HTMLElement).getBoundingClientRect().width,
        room: ((document.getElementById('calc') as HTMLElement).parentElement as HTMLElement).clientWidth,
      }));
      expect(table).toBeLessThanOrEqual(room);
      // No text is wider than its cell
      const spills = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('#calc th, #calc td:not(.split):not(.join)')]
          .filter(cell => cell.offsetParent !== null && cell.scrollWidth > cell.clientWidth + 1)
          .map(cell => cell.className || cell.id),
      );
      expect(spills).toEqual([]);
    });
  }

  test('hiding Split and Join takes their columns away', async ({ page }) => {
    await importDesign(page, design(4));
    const noteWidth = () => page.evaluate(() => (document.querySelector('#calcbody td.note') as HTMLElement).getBoundingClientRect().right);
    const tableRight = () => page.evaluate(() => (document.getElementById('calc') as HTMLElement).getBoundingClientRect().right);
    expect(await noteWidth()).toBeLessThan((await tableRight()) - 100);
    await page.locator('#toggleSplitJoin').click();
    // The Note column now ends the table
    expect(Math.abs((await noteWidth()) - (await tableRight()))).toBeLessThan(2);
    await page.locator('#toggleSplitJoin').click();
    expect(await noteWidth()).toBeLessThan((await tableRight()) - 100);
  });
});
