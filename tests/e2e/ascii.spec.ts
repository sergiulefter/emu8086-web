// The ascii codes window reproduces EMU8086 4.08: 8 columns of 32 codes filled top to bottom, control
// codes shown as red names, and a click switching the numbers between grey decimal and green hexadecimal.
import { expect, test, type Locator } from '@playwright/test';
import { freshApp } from './helpers';

/** Bounding box of one colour in the drawn table, or null: [left, top, right, bottom]. */
const ink = (table: Locator, color: [number, number, number], width = 647) =>
  table.locator('canvas').evaluate((el, { color, width }) => {
    const c = el as HTMLCanvasElement;
    const d = c.getContext('2d')!.getImageData(0, 0, width, c.height).data;
    let box: number[] | null = null;
    for (let i = 0; i < d.length; i += 4) {
      if (color.some((v, k) => d[i + k] !== v)) continue;
      const x = (i / 4) % width;
      const y = Math.floor(i / 4 / width);
      box = box ? [Math.min(box[0], x), box[1], Math.max(box[2], x), y] : [x, y, x, y];
    }
    return box;
  }, { color, width });

const GREY: [number, number, number] = [0x75, 0x75, 0x75];
const GREEN: [number, number, number] = [0, 0x75, 0];

test('ascii codes window matches EMU8086 4.08', async ({ page }) => {
  await freshApp(page);
  await page.getByRole('menuitem', { name: 'ascii codes' }).click();
  const table = page.getByTestId('ascii-table');
  await expect(table.locator('.ascii-cell')).toHaveCount(256);

  // column-major: the first column is 0-31, the second starts at 32
  const cols = table.locator('.ascii-col');
  await expect(cols).toHaveCount(8);
  await expect(cols.nth(0).locator('.ascii-cell').first()).toHaveText('000: null');
  await expect(cols.nth(0).locator('.ascii-cell').last()).toHaveText('031: ▼');
  await expect(cols.nth(1).locator('.ascii-cell').first()).toHaveText('032: spa');
  await expect(table.locator('[data-code="65"]')).toHaveText('065: A');
  await expect(table.locator('[data-code="255"]')).toHaveText('255: res');

  // control names are red, in EMU8086's spelling
  const names = await table.locator('.name').allTextContents();
  expect(names).toEqual(['null', 'beep', 'back', 'tab', 'newl', 'cret', 'spa', 'res']);
  await expect(table.locator('[data-code="7"] .name')).toHaveCSS('color', 'rgb(255, 0, 0)');

  // a click switches to hexadecimal and back
  await table.click();
  await expect(table.locator('[data-code="65"]')).toHaveText('41: A');
  await expect(table.locator('[data-code="255"]')).toHaveText('FF: res');
  await expect(table.locator('[data-code="65"] .n')).toHaveCSS('color', 'rgb(0, 117, 0)');
  await table.click();
  await expect(table.locator('[data-code="65"]')).toHaveText('065: A');
  await expect(table.locator('[data-code="65"] .n')).toHaveCSS('color', 'rgb(117, 117, 117)');
});

test('ascii codes table is drawn at EMU8086 4.08 positions and colours', async ({ page }) => {
  await freshApp(page);
  await page.getByRole('menuitem', { name: 'ascii codes' }).click();
  const table = page.getByTestId('ascii-table');
  // the client area measured in EMU8086 4.08
  expect(await table.evaluate((el) => [el.clientWidth, el.clientHeight])).toEqual([647, 398]);

  // first column: decimal numbers start at x = 7, hexadecimal ones a character later; the rest stays put
  expect((await ink(table, GREY, 47))![0]).toBe(7);
  expect(await ink(table, GREEN)).toBeNull();
  const glyphs = await ink(table, [0, 0, 0]);
  const names = await ink(table, [255, 0, 0]);
  expect(names!.slice(0, 1)).toEqual([47]);

  await table.click();
  expect((await ink(table, GREEN, 47))![0]).toBe(15);
  expect(await ink(table, GREY)).toBeNull();
  expect(await ink(table, [0, 0, 0])).toEqual(glyphs);
  expect(await ink(table, [255, 0, 0])).toEqual(names);
});

test('ascii codes window switches with any button, once per double-click, and reopens in decimal', async ({ page }) => {
  await freshApp(page);
  const menu = page.getByRole('menuitem', { name: 'ascii codes' });
  await menu.click();
  const table = page.getByTestId('ascii-table');
  const a = table.locator('[data-code="65"]');
  await table.click({ button: 'right' });
  await expect(a).toHaveText('41: A');
  await table.click({ button: 'middle', position: { x: 100, y: 100 } });
  await expect(a).toHaveText('065: A');
  await table.dblclick({ position: { x: 200, y: 200 } });
  await expect(a).toHaveText('41: A');
  await table.dblclick({ button: 'right', position: { x: 300, y: 100 } });
  await expect(a).toHaveText('065: A');

  await table.click({ position: { x: 400, y: 300 } });
  await expect(a).toHaveText('41: A');
  await page.locator('[data-win="ascii"]').getByRole('button', { name: 'Close' }).click();
  await expect(table).toBeHidden();
  await menu.click();
  await expect(a).toHaveText('065: A');
});
