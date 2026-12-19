import { test, expect, type Page } from '@playwright/test';

// How many history entries each kind of change adds, and what each entry holds. The page remembers what it last
// wrote to history, so these cover every way history can change without the page writing it.

const snap = (page: Page) => page.evaluate(() => ({ length: history.length, state: JSON.stringify(history.state) }));

const split = (page: Page, cidr: string) =>
  page.evaluate(cidr => (document.querySelector(`td.split[data-subnet="${cidr}"]`) as HTMLElement).click(), cidr);

const note = (page: Page, cidr: string, text: string) =>
  page.evaluate(
    ([cidr, text]) => {
      const input = document.querySelector(`td.note input[data-subnet="${cidr}"]`) as HTMLInputElement;
      input.value = text;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    },
    [cidr, text] as const,
  );

const importText = (page: Page, text: string) =>
  page.evaluate(text => {
    (document.getElementById('importExportArea') as HTMLTextAreaElement).value = text;
    (document.getElementById('importBtn') as HTMLElement).click();
  }, text);

const design = (subnets: object) =>
  JSON.stringify({ config_version: '2', base_network: '10.0.0.0/24', subnets: { '10.0.0.0/24': subnets } });

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.fill('#network', '10.0.0.0');
  await page.fill('#netsize', '24');
  await page.click('#btn_go');
  await expect(page.locator('#calcbody tr')).toHaveCount(1);
});

test('a change that changes nothing adds no entry', async ({ page }) => {
  const start = await snap(page);
  await split(page, '10.0.0.0/24');
  await note(page, '10.0.0.0/25', 'a');
  const afterNote = await snap(page);
  expect(afterNote.length).toBe(start.length + 2);
  await note(page, '10.0.0.0/25', 'a');
  expect(await snap(page)).toEqual(afterNote);
  // Away and back again: two entries, and the last holds the same design as two steps before
  await note(page, '10.0.0.0/25', '');
  await note(page, '10.0.0.0/25', 'a');
  const again = await snap(page);
  expect(again.length).toBe(afterNote.length + 2);
  expect(again.state).toBe(afterNote.state);
});

test('Back, then a change, replaces the entries ahead', async ({ page }) => {
  const start = await snap(page);
  await split(page, '10.0.0.0/24');
  const afterSplit = await snap(page);
  await note(page, '10.0.0.0/25', 'a');
  await page.goBack();
  await expect(page.locator('td.note input[data-subnet="10.0.0.0/25"]')).toHaveValue('');
  expect((await snap(page)).state).toBe(afterSplit.state);
  // The same design as the entry Back went to adds nothing
  await note(page, '10.0.0.0/25', '');
  expect((await snap(page)).state).toBe(afterSplit.state);
  await note(page, '10.0.0.0/25', 'b');
  const after = await snap(page);
  expect(after.length).toBe(start.length + 2);
  expect(after.state).toContain('"_note":"b"');
  await page.goBack();
  await expect(page.locator('td.note input[data-subnet="10.0.0.0/25"]')).toHaveValue('');
  await page.goForward();
  await expect(page.locator('td.note input[data-subnet="10.0.0.0/25"]')).toHaveValue('b');
});

test('Back to the first entry, then a change', async ({ page }) => {
  const start = await snap(page);
  await split(page, '10.0.0.0/24');
  await split(page, '10.0.0.0/25');
  await page.goBack();
  await page.goBack();
  await expect(page.locator('#calcbody tr')).toHaveCount(1);
  expect((await snap(page)).state).toBe(start.state);
  await note(page, '10.0.0.0/24', 'first');
  const after = await snap(page);
  expect(after.length).toBe(start.length + 1);
  expect(after.state).toBe(design({ _note: 'first' }));
});

test('an import adds no entry, and the next change records the imported design', async ({ page }) => {
  await split(page, '10.0.0.0/24');
  const before = await snap(page);
  const imported = design({ '10.0.0.0/25': { _note: 'x' }, '10.0.0.128/25': {} });
  await importText(page, imported);
  await expect(page.locator('#calcbody tr')).toHaveCount(2);
  expect(await snap(page)).toEqual(before);
  // Leaving the note as it is still records the import, because history does not hold it yet
  await note(page, '10.0.0.0/25', 'x');
  const after = await snap(page);
  expect(after.length).toBe(before.length + 1);
  expect(after.state).toBe(imported);
  // Importing what history already holds, then changing nothing, adds nothing
  await importText(page, imported);
  await note(page, '10.0.0.0/25', 'x');
  expect(await snap(page)).toEqual(after);
});

test('a reload starts again from what history holds', async ({ page }) => {
  await split(page, '10.0.0.0/24');
  await note(page, '10.0.0.0/25', 'kept');
  const before = await snap(page);
  await page.reload();
  await expect(page.locator('#calcbody tr')).toHaveCount(1);
  const reloaded = await snap(page);
  expect(reloaded.length).toBe(before.length);
  // The page writes its own design over the entry it reloads into
  const root = (await page.locator('#calcbody tr').getAttribute('aria-label')) ?? '';
  expect(reloaded.state).toContain(`"${root}":{}`);
  await note(page, root, '');
  expect(await snap(page)).toEqual(reloaded);
  await split(page, root);
  expect((await snap(page)).length).toBe(before.length + 1);
  await page.goBack();
  await expect(page.locator('#calcbody tr')).toHaveCount(1);
});

test('after a change of address fragment the next change replaces that entry', async ({ page }) => {
  await split(page, '10.0.0.0/24');
  await page.evaluate(() => {
    window.location.hash = 'elsewhere';
  });
  await expect.poll(() => page.evaluate(() => history.state)).toBeNull();
  const atFragment = await snap(page);
  await note(page, '10.0.0.0/25', 'n');
  const after = await snap(page);
  expect(after.length).toBe(atFragment.length);
  expect(after.state).toContain('"_note":"n"');
});

test('Back while a note is being typed restores the earlier design without the typed text', async ({ page }) => {
  // Chromium sends focusout when a redraw removes the focused field, and Firefox lets the typing pause run out on
  // the removed field. Either would save the typed text into the design that Back has just restored.
  await split(page, '10.0.0.0/24');
  await note(page, '10.0.0.0/25', 'r');
  const field = page.locator('td.note input[data-subnet="10.0.0.0/25"]');
  await field.click();
  await field.pressSequentially('x');
  await page.goBack();
  await page.waitForTimeout(1500); // longer than the pause before a typed note is saved
  const shown = await page.evaluate(() => {
    const notes = (node: Record<string, unknown>, found: string[] = []): string[] => {
      for (const [key, value] of Object.entries(node)) {
        if (key.startsWith('_')) continue;
        const child = value as Record<string, unknown>;
        if (Object.keys(child).some(name => !name.startsWith('_'))) notes(child, found);
        else found.push(typeof child['_note'] === 'string' ? child['_note'] : '');
      }
      return found;
    };
    return {
      table: [...document.querySelectorAll<HTMLInputElement>('#calcbody td.note input')].map(input => input.value),
      design: notes((history.state as { subnets: Record<string, unknown> }).subnets),
    };
  });
  expect(shown.table).toEqual(['', '']);
  expect(shown.design).toEqual(['', '']);
  // Nothing was written on top of the step that Back left, so Forward still leads to the saved note
  await page.goForward();
  await expect(field).toHaveValue('r');
});
