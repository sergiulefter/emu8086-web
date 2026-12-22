import { expect, test, type Page } from '@playwright/test';
import { freshApp, pasteSource, ram, step } from './helpers';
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

/** Outer size of the screen window as [width, height]. */
async function screenSize(page: Page): Promise<number[]> {
  const b = (await page.locator('[data-win=screen]').boundingBox())!;
  return [Math.round(b.width), Math.round(b.height)];
}

/** Shows the screen window in its text mode and returns its size. */
async function openScreen(page: Page): Promise<number[]> {
  await page.evaluate(() => (window as unknown as { __studio: { open(id: string): void } }).__studio.open('screen'));
  await expect(page.locator('[data-win=screen] canvas')).toHaveAttribute('data-video-mode', 'text');
  return screenSize(page);
}

test('video mode 13h: the screen shows the picture drawn with INT 10h/0Ch, then returns to text', async ({ page }) => {
  await pasteSource(page, example('pixels.asm'));
  await page.getByRole('button', { name: 'emulate', exact: true }).click();
  const textSize = await openScreen(page);
  await page.getByRole('button', { name: 'run', exact: true }).click();

  const screen = page.locator('[data-win=screen]');
  const canvas = screen.locator('canvas');
  await expect(screen).toBeVisible();
  await expect(screen.locator('.ttext')).toHaveText('emulator screen (40x25 chars)(320x200 pixels)');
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
  // as in EMU8086 the picture is not scaled (320x200 at the top left) and the window is fitted around it
  const box = (await canvas.boundingBox())!;
  const wrapBox = (await screen.locator('.screen-wrap').boundingBox())!;
  expect([box.width, box.height]).toEqual([320, 200]);
  expect([box.x - wrapBox.x, box.y - wrapBox.y]).toEqual([0, 0]);
  expect([wrapBox.width, wrapBox.height]).toEqual([320, 200]);
  await expect(page.locator('.taskbar .task[title="emulator screen (40x25 chars)(320x200 pixels)"]')).toBeVisible();
  // the saved layout keeps the text-mode size
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('8086studio.layout.v1') ?? '{}').screen);
  if (saved) expect(saved.w).toBeGreaterThan(400);

  await screen.locator('.screen-wrap').click();
  await page.keyboard.press('Space');
  await expect(page.locator('[data-win=message]')).toContainText('PROGRAM HAS RETURNED CONTROL');
  await expect(screen.locator('.ttext')).toHaveText('emulator screen (80x25 chars)');
  await expect(canvas).toHaveAttribute('data-video-mode', 'text');
  await expect(screen.getByRole('button', { name: 'change font' })).toBeEnabled();
  // back in text mode the window has its text-mode size again
  expect(await screenSize(page)).toEqual(textSize);
});

test('video mode 13h: step back over the mode set gives the screen window its text size again', async ({ page }) => {
  await pasteSource(page, 'org 100h\nmov ax, 13h\nint 10h\nmov ah, 0\nint 16h\nret');
  await page.getByRole('button', { name: 'emulate', exact: true }).click();
  const textSize = await openScreen(page);
  await step(page, 3); // MOV, INT 10h into the BIOS, and the BIOS instruction that sets the mode
  const screen = page.locator('[data-win=screen]');
  await expect(screen.locator('canvas')).toHaveAttribute('data-video-mode', '13h');
  expect(await screen.locator('.screen-wrap').evaluate((e) => [e.clientWidth, e.clientHeight])).toEqual([320, 200]);
  await page.getByRole('button', { name: 'step back' }).click();
  await expect(screen.locator('canvas')).toHaveAttribute('data-video-mode', 'text');
  expect(await screenSize(page)).toEqual(textSize);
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
  await expect(screen.locator('.ttext')).toHaveText('emulator screen (40x25 chars)(320x200 pixels)');
});

test('video mode 13h: characters are painted into the picture', async ({ page }) => {
  await pasteSource(page, 'org 100h\nmov ax, 13h\nint 10h\nmov ah, 09h\nmov al, 0DBh\nmov bx, 0Eh\nmov cx, 1\nint 10h\nmov ah, 0\nint 16h\nret');
  await page.getByRole('button', { name: 'emulate', exact: true }).click();
  await page.getByRole('button', { name: 'run', exact: true }).click();
  await expect(page.locator('[data-win=screen] .screen-hint')).toContainText('waiting for a key');
  expect(await canvasPixel(page, 7, 7)).toEqual([0xff, 0xff, 0x55]); // a full block in yellow, 8x8 pixels
  expect(await canvasPixel(page, 8, 7)).toEqual([0, 0, 0]);
  expect(await canvasPixel(page, 7, 8)).toEqual([0, 0, 0]);
});

test('mouse: the example draws where the left button is held, until a key is pressed', async ({ page }) => {
  await pasteSource(page, example('mouse.asm'));
  await page.getByRole('button', { name: 'emulate', exact: true }).click();
  // The limit counts from the last mouse read, so a low one does not stop a program that polls the mouse.
  await page.evaluate(() => (window as unknown as { __studio: { updateSettings(s: object): void } }).__studio.updateSettings({ instructionLimit: 1000 }));
  await page.getByRole('button', { name: 'run', exact: true }).click();
  const canvas = page.locator('[data-win=screen] canvas');
  await expect(canvas).toHaveAttribute('data-video-mode', '13h');
  const box = (await canvas.boundingBox())!;
  const at = (x: number, y: number) => page.mouse.move(box.x + x + 0.5, box.y + y + 0.5);
  const yellow = [0xff, 0xff, 0x55];

  await at(40, 60); // no button: nothing is drawn
  await at(100, 120);
  await page.mouse.down();
  await expect.poll(() => canvasPixel(page, 100, 120)).toEqual(yellow);
  await at(319, 199);
  await expect.poll(() => canvasPixel(page, 319, 199)).toEqual(yellow);
  await page.mouse.move(box.x - 60, box.y + 90.5); // dragged out of the picture: the nearest edge
  await expect.poll(() => canvasPixel(page, 0, 90)).toEqual(yellow);
  await page.mouse.up();
  await at(200, 100);
  expect(await canvasPixel(page, 40, 60)).toEqual([0, 0, 0]);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  expect(await canvasPixel(page, 200, 100)).toEqual([0, 0, 0]);

  await page.keyboard.press('Space'); // the click on the screen gave it the keyboard
  await expect(page.locator('[data-win=message]')).toContainText('PROGRAM HAS RETURNED CONTROL');
});
