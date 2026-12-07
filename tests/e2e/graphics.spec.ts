import { expect, test, type Page } from '@playwright/test';
import { freshApp, pasteSource, ram } from './helpers';
import { EXAMPLES } from '../../src/examples';

test.beforeEach(async ({ page }) => freshApp(page));

const example = (fileName: string) => EXAMPLES.find((e) => e.fileName === fileName)!.source;

/** Colour of one pixel of the 320x200 screen canvas as [r, g, b]. */
async function canvasPixel(page: Page, x: number, y: number): Promise<number[]> {
  return page.evaluate(([px, py]) => {
    const canvas = document.querySelector('[data-win=screen] canvas') as HTMLCanvasElement;
    return Array.from(canvas.getContext('2d')!.getImageData(px, py, 1, 1).data.slice(0, 3));
  }, [x, y]);
}

test('video mode 13h: the screen shows the picture drawn with INT 10h/0Ch, then returns to text', async ({ page }) => {
  await pasteSource(page, example('pixels.asm'));
  await page.getByRole('button', { name: 'emulate', exact: true }).click();
  await page.getByRole('button', { name: 'run', exact: true }).click();

  const screen = page.locator('[data-win=screen]');
  const canvas = screen.locator('canvas');
  await expect(screen).toBeVisible();
  await expect(screen.locator('.ttext')).toHaveText('emulator screen (320x200 pixels)');
  await expect(canvas).toHaveAttribute('data-video-mode', '13h');
  await expect(canvas).toHaveAttribute('width', '320');
  await expect(canvas).toHaveAttribute('height', '200');
  await expect(screen.locator('.screen-hint')).toContainText('waiting for a key');
  await expect(screen.locator('.vga-cursor')).toHaveCount(0);
  await expect(screen.getByRole('button', { name: 'change font' })).toBeDisabled();

  expect(await ram(page, 0xa0000 + 50 * 320 + 160, 1)).toEqual([14]);
  expect(await canvasPixel(page, 160, 50)).toEqual([0xff, 0xff, 0x55]); // yellow top edge
  expect(await canvasPixel(page, 110, 100)).toEqual([0x55, 0xff, 0x55]); // light green left edge
  expect(await canvasPixel(page, 160, 100)).toEqual([0xff, 0x55, 0x55]); // light red diagonal
  expect(await canvasPixel(page, 161, 100)).toEqual([0, 0, 0]);
  // the picture is scaled by a whole number of square pixels
  const box = (await canvas.boundingBox())!;
  expect(box.width / box.height).toBeCloseTo(1.6, 2);

  await screen.locator('.screen-wrap').click();
  await page.keyboard.press('Space');
  await expect(page.locator('[data-win=message]')).toContainText('PROGRAM HAS RETURNED CONTROL');
  await expect(screen.locator('.ttext')).toHaveText('emulator screen (80x25 chars)');
  await expect(canvas).toHaveAttribute('data-video-mode', 'text');
  await expect(screen.getByRole('button', { name: 'change font' })).toBeEnabled();
});

test('video mode 13h: bytes written to A000h appear in the default 256-colour palette; clear screen works', async ({ page }) => {
  await pasteSource(page, example('colours256.asm'));
  await page.getByRole('button', { name: 'emulate', exact: true }).click();
  await page.getByRole('button', { name: 'run', exact: true }).click();
  const screen = page.locator('[data-win=screen]');
  await expect(screen.locator('.screen-hint')).toContainText('waiting for a key');

  // square (row, column) of the 16 x 16 grid holds colour row * 16 + column
  expect(await canvasPixel(page, 1 * 20 + 5, 5)).toEqual([0, 0, 0xaa]); // 1 blue
  expect(await canvasPixel(page, 6 * 20 + 5, 5)).toEqual([0xaa, 0x55, 0]); // 6 brown
  expect(await canvasPixel(page, 15 * 20 + 5, 5)).toEqual([0xff, 0xff, 0xff]); // 15 white
  expect(await canvasPixel(page, 15 * 20 + 5, 12 + 5)).toEqual([0xff, 0xff, 0xff]); // 31 last grey
  expect(await canvasPixel(page, 8 * 20 + 5, 2 * 12 + 5)).toEqual([0xff, 0, 0]); // 40 red
  expect(await canvasPixel(page, 0 * 20 + 5, 3 * 12 + 5)).toEqual([0, 0xff, 0]); // 48 green
  expect(await canvasPixel(page, 5, 195)).toEqual([0, 0, 0]); // below the grid

  await screen.getByRole('button', { name: 'clear screen' }).click();
  expect(await canvasPixel(page, 15 * 20 + 5, 5)).toEqual([0, 0, 0]);
  expect(await ram(page, 0xa0000 + 15 * 20 + 5, 1)).toEqual([0]);
  await expect(screen.locator('.ttext')).toHaveText('emulator screen (320x200 pixels)');
});

test('video mode 13h: text output stops with an explicit message', async ({ page }) => {
  await pasteSource(page, 'org 100h\nmov ax, 13h\nint 10h\nmov ah, 0Eh\nmov al, 41h\nint 10h\nret');
  await page.getByRole('button', { name: 'emulate', exact: true }).click();
  await page.getByRole('button', { name: 'run', exact: true }).click();
  await expect(page.locator('[data-win=message]')).toContainText('INT 10h function 0Eh (teletype output) in video mode 13h');
  await expect(page.locator('[data-win=message]')).toContainText('is not supported by emu8086-web');
});
