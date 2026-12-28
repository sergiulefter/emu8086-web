// Virtual devices: windows that a program controls with IN and OUT, opened by #start= or from the menu.
import { expect, test, type Page } from '@playwright/test';
import { freshApp, pasteSource, step } from './helpers';
import { EXAMPLES } from '../../src/examples';

test.beforeEach(async ({ page }) => freshApp(page));

const example = (fileName: string) => EXAMPLES.find((e) => e.fileName === fileName)!.source;
const emulate = (page: Page) => page.getByRole('button', { name: 'emulate', exact: true }).click();

test('LED display: opens with the program, shows port 199 and follows step back', async ({ page }) => {
  await pasteSource(page, '#start=led_display.exe#\n#make_bin#\nmov ax, 1234\nout 199, ax\nmov ax, -5678\nout 199, ax\nhlt');
  await emulate(page);
  const led = page.locator('[data-win=led]');
  const value = page.getByTestId('led-value');
  await expect(led).toBeVisible();
  await expect(led.locator('.ttext')).toHaveText('LED display');
  // the client area measured in EMU8086 4.08
  expect(await led.locator('.device-led').evaluate((el) => [el.clientWidth, el.clientHeight])).toEqual([165, 72]);
  await expect(value).toHaveAttribute('aria-label', '00000');
  await expect(value.locator('svg')).toHaveCount(5);
  // the emulator stays the active window
  await expect(page.locator('[data-win=emulator]')).toHaveClass(/active/);

  await step(page, 2);
  await expect(value).toHaveAttribute('aria-label', '01234');
  await step(page, 2);
  await expect(value).toHaveAttribute('aria-label', '-05678');
  await expect(value.locator('.minus')).toHaveCSS('background-color', 'rgb(0, 255, 0)');
  await page.keyboard.press('F6');
  await expect(value).toHaveAttribute('aria-label', '01234');

  // reset keeps the ports, and the device outlives the emulator window
  await page.locator('[data-win=emulator]').getByRole('button', { name: 'reset', exact: true }).click();
  await expect(value).toHaveAttribute('aria-label', '01234');
  await page.locator('[data-win=emulator]').getByRole('button', { name: 'Close' }).click();
  await expect(led).toBeVisible();
  await led.getByRole('button', { name: 'Close' }).click();
  await expect(led).toBeHidden();
});

test('LED display: the example counts while it runs', async ({ page }) => {
  await pasteSource(page, example('led.asm'));
  await emulate(page);
  await page.getByRole('button', { name: 'run', exact: true }).click();
  const value = page.getByTestId('led-value');
  await expect(value).toHaveAttribute('aria-label', '00010');
  await expect(value).toHaveAttribute('aria-label', '00008');
});

test('a device opens from the menu, and an unknown one in #start= shows a message', async ({ page }) => {
  await pasteSource(page, '#start=nothere.exe#\norg 100h\nret');
  await emulate(page);
  const message = page.locator('[data-win=message]');
  await expect(message).toContainText('#start=nothere.exe#');
  await expect(message).toContainText('cannot start this device.');
  await message.getByRole('button', { name: 'OK' }).click();

  const led = page.locator('[data-win=led]');
  await expect(led).toBeHidden();
  await page.locator('[data-win=emulator]').getByRole('menuitem', { name: 'virtual devices' }).click();
  await page.getByRole('menuitem', { name: 'LED_Display.exe' }).click();
  await expect(led).toBeVisible();
  await expect(page.locator('.taskbar').getByRole('button', { name: 'LED display' })).toBeVisible();
});
