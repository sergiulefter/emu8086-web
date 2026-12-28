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
  // each number stays for half a second, so only the last one is certain to be seen
  const value = page.getByTestId('led-value');
  await expect(value).toHaveAttribute('aria-label', /^0000[1-9]$/);
  await expect(value).toHaveAttribute('aria-label', '-00010', { timeout: 30_000 });
});

test('traffic lights: lamps follow port 4 and the cars obey them', async ({ page }) => {
  await pasteSource(page, '#start=traffic_lights.exe#\n#make_bin#\nmov ax, 001001110001b\nout 4, ax\nmov ax, 100000000000b\nout 4, ax\nhlt');
  await emulate(page);
  const traffic = page.locator('[data-win=traffic]');
  await expect(traffic.locator('.ttext')).toHaveText('Traffic Lights');
  expect(await traffic.locator('.device-traffic').evaluate((el) => [el.clientWidth, el.clientHeight])).toEqual([225, 256]);
  const bits = page.getByTestId('traffic-bits');
  await expect(bits).toHaveAttribute('aria-label', 'bottom: off; right: off; top: off; left: off');
  await step(page, 2);
  await expect(bits).toHaveAttribute('aria-label', 'bottom: red; right: yellow green; top: red; left: red');
  await expect(bits).toContainText('0000001001110001');

  // the car on the green road drives, the others end up waiting before their light
  const car = (road: string) => traffic.locator(`[data-car=${road}]`);
  await expect(car('left')).toHaveAttribute('data-at', '27', { timeout: 15_000 });
  await expect(car('top')).toHaveAttribute('data-at', '7');
  await expect(car('bottom')).toHaveAttribute('data-at', '137');
  const from = await car('right').getAttribute('data-at');
  await expect(car('right')).not.toHaveAttribute('data-at', from!);

  await step(page, 2);
  await expect(bits).toHaveAttribute('aria-label', 'bottom: off; right: off; top: off; left: green');
  await expect(car('left')).not.toHaveAttribute('data-at', '27');
  await expect(car('right')).toHaveAttribute('data-at', /^16[15]$/, { timeout: 15_000 });
});

test('traffic lights: the example switches the lights while it runs', async ({ page }) => {
  await pasteSource(page, example('traffic.asm'));
  await emulate(page);
  await page.getByRole('button', { name: 'run', exact: true }).click();
  const bits = page.getByTestId('traffic-bits');
  // the green lights stay on for four seconds
  await expect(bits).toHaveAttribute('aria-label', 'bottom: red; right: green; top: red; left: green', { timeout: 20_000 });
  await expect(bits).toHaveAttribute('aria-label', 'bottom: green; right: red; top: green; left: red', { timeout: 20_000 });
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
