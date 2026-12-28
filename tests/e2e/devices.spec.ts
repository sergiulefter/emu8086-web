// Virtual devices: windows that a program controls with IN and OUT, opened by #start= or from the menu.
import { expect, test, type Page } from '@playwright/test';
import { freshApp, pasteSource, reg, step } from './helpers';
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

test('simple i/o: the boxes write and show ports 110 and 112', async ({ page }) => {
  await pasteSource(page, '#start=simple.exe#\n#make_bin#\nin al, 110\nmov bx, ax\nin ax, 112\nmov ax, 0A7h\nout 110, al\nmov ax, 1234h\nout 112, ax\nhlt');
  await emulate(page);
  const simple = page.locator('[data-win=simple]');
  await expect(simple.locator('.ttext')).toHaveText('simple io test');
  expect(await simple.locator('.device-simple').evaluate((el) => [el.clientWidth, el.clientHeight])).toEqual([270, 165]);
  const writeByte = simple.getByLabel('write byte to port 110');
  const writeWord = simple.getByLabel('write word to port 112');
  const readByte = simple.getByLabel('read byte from port 110');
  const readWord = simple.getByLabel('read word from port 112');
  await expect(readByte).toHaveValue('0h');
  await expect(readWord).toHaveValue('0h');

  // the program reads what the user types
  await writeByte.pressSequentially('5Ch');
  await expect(readByte).toHaveValue('5Ch');
  await writeWord.pressSequentially('300');
  await expect(readWord).toHaveValue('12Ch');
  await step(page, 2);
  expect(await reg(page, 'BL')).toBe('5C');
  await step(page, 1);
  expect([await reg(page, 'AH'), await reg(page, 'AL')]).toEqual(['01', '2C']);

  // and the user sees what the program writes; Enter writes the typed number again
  await step(page, 4);
  await expect(readByte).toHaveValue('A7h');
  await expect(readWord).toHaveValue('1234h');
  await expect(writeByte).toHaveValue('5Ch');
  await writeByte.press('Enter');
  await expect(readByte).toHaveValue('5Ch');

  // too large: red and cut to a byte; more than 32 bits: a message, and the box is empty again
  await writeByte.fill('300');
  await expect(readByte).toHaveValue('2Ch');
  await expect(writeByte).toHaveCSS('color', 'rgb(255, 0, 0)');
  await writeByte.fill('9999999999');
  await expect(page.locator('[data-win=message]')).toContainText('Overflow: 9999999999');
  await expect(writeByte).toHaveValue('');
  await expect(readByte).toHaveValue('0h');
});

test('simple i/o: the example squares the typed number', async ({ page }) => {
  await pasteSource(page, example('simple.asm'));
  await emulate(page);
  await page.getByRole('button', { name: 'run', exact: true }).click();
  const simple = page.locator('[data-win=simple]');
  await simple.getByLabel('write byte to port 110').pressSequentially('12');
  await expect(simple.getByLabel('read word from port 112')).toHaveValue('90h');
  await simple.getByLabel('write byte to port 110').fill('255');
  await expect(simple.getByLabel('read word from port 112')).toHaveValue('FE01h');
});

test('printer: prints characters, wraps, scrolls and starts a new page', async ({ page }) => {
  await pasteSource(page, "#start=printer.exe#\n#make_bin#\nmov al, 'H'\nout 130, al\nin al, 130\nmov cx, 40\nmov al, 'x'\nn: out 130, al\nloop n\nmov cx, 30\nmov al, 10\nl: out 130, al\nloop l\nmov al, 'E'\nout 130, al\nhlt");
  await emulate(page);
  const printer = page.locator('[data-win=printer]');
  const paper = page.getByTestId('paper');
  await expect(printer.locator('.ttext')).toHaveText('printer emulation');
  await expect(paper).toHaveText('');
  await step(page, 2);
  await expect(paper).toHaveText('H');
  await step(page, 1);
  expect(await reg(page, 'AL')).toBe('00'); // the printer is ready again

  await page.getByRole('button', { name: 'run', exact: true }).click();
  const text = () => paper.evaluate((el) => el.textContent!.split('\n'));
  await expect.poll(async () => (await text()).at(-1)).toBe('E');
  const lines = await text();
  expect(lines.slice(0, 2)).toEqual(['H' + 'x'.repeat(32), 'x'.repeat(8)]);
  expect(lines.length).toBe(32);
  // a full line is as wide as the paper, and the last line is in view
  expect(await paper.evaluate((el) => [el.scrollWidth <= el.clientWidth, el.scrollTop > 0, Math.abs(el.scrollHeight - el.clientHeight - el.scrollTop) <= 1])).toEqual([true, true, true]);
  await page.locator('[data-win=message]').getByRole('button', { name: 'OK' }).click();
  await printer.getByRole('button', { name: 'new page' }).click();
  await expect(paper).toHaveText('');
});

test('printer: the example prints a page', async ({ page }) => {
  await pasteSource(page, example('printer.asm'));
  await emulate(page);
  await page.getByRole('button', { name: 'run', exact: true }).click();
  await expect.poll(() => page.getByTestId('paper').evaluate((el) => el.textContent)).toBe('SHOPPING LIST\n-------------\n2  bread\n6  eggs\n1  milk\n');
});

test('VGA state: a program that waits for the vertical retrace goes on', async ({ page }) => {
  await pasteSource(page, example('vga_state.asm'));
  await emulate(page);
  const vga = page.locator('[data-win=vga]');
  await expect(vga.locator('.ttext')).toHaveText('VGA STATE');
  await expect(vga.locator('.device-vga')).toHaveText('EMULATION');
  await page.getByRole('button', { name: 'run', exact: true }).click();
  // three retraces take six seconds; the instruction limit must not stop the waiting loops
  await expect(page.locator('[data-win=message]')).toContainText('PROGRAM HAS RETURNED CONTROL', { timeout: 30_000 });
  expect(await reg(page, 'DL')).toBe('33');

  // it is a tool window with only a close button
  await page.locator('[data-win=message]').getByRole('button', { name: 'OK' }).click();
  await vga.getByRole('button', { name: 'Close' }).click();
  await expect(vga).toBeHidden();
});

test('thermometer: the button and port 127 heat, and the air temperature cools', async ({ page }) => {
  await pasteSource(page, '#start=thermometer.exe#\n#make_bin#\nmov al, 0\nout 127, al\nin al, 125\nhlt');
  await emulate(page);
  const thermometer = page.locator('[data-win=thermometer]');
  const temperature = page.getByTestId('temperature');
  const heater = page.getByTestId('heater');
  const degrees = async () => Number.parseInt((await temperature.textContent())!, 10);
  await expect(thermometer.locator('.ttext')).toHaveText('thermometer & heater - io device');
  expect(await thermometer.locator('.device-thermometer').evaluate((el) => [el.clientWidth, el.clientHeight])).toEqual([329, 533]);
  await expect(temperature).toHaveText('0 °');
  await expect(thermometer.locator('.flame')).toHaveCount(0);

  await thermometer.getByRole('button', { name: 'turn the heater on' }).click();
  await expect(heater).toHaveText('00000001');
  await expect(thermometer.locator('.flame')).toHaveCount(1);
  await expect.poll(degrees, { timeout: 15_000 }).toBeGreaterThan(5);

  await step(page, 2);
  await expect(heater).toHaveText('00000000');
  await expect(thermometer.locator('.flame')).toHaveCount(0);
  await step(page, 1);
  expect(Number.parseInt(await reg(page, 'AL'), 16)).toBeGreaterThanOrEqual(4);

  await thermometer.getByLabel('air temperature:').fill('-5');
  await expect.poll(degrees, { timeout: 40_000, intervals: [500] }).toBeLessThan(0);
});

test('thermometer: the example turns the heater off at 40 degrees', async ({ page }) => {
  await pasteSource(page, example('thermometer.asm'));
  await emulate(page);
  await page.getByRole('button', { name: 'run', exact: true }).click();
  await expect(page.getByTestId('heater')).toHaveText('00000001');
  await expect(page.getByTestId('heater')).toHaveText('00000000', { timeout: 40_000 });
  await expect(page.getByTestId('temperature')).toHaveText(/^(39|40|41) °$/);
});

test('stepper motor: magnets turn the rotor, and bit 7 tells when it is ready', async ({ page }) => {
  await pasteSource(page, '#start=stepper_motor.exe#\n#make_bin#\nmov al, 110b\nout 7, al\nmov al, 011b\nout 7, al\nin al, 7\nhlt');
  await emulate(page);
  const motor = page.locator('[data-win=stepper]');
  const rotor = page.getByTestId('rotor');
  const bits = page.getByTestId('stepper-bits');
  await expect(motor.locator('.ttext')).toHaveText('stepper-motor on port 7');
  expect(await motor.locator('.device-stepper').evaluate((el) => [el.clientWidth, el.clientHeight])).toEqual([231, 190]);
  await expect(bits).toHaveText('10000000');
  await expect(rotor).toHaveAttribute('data-position', '0');

  await step(page, 2);
  await expect(bits).toHaveText('10000110');
  await expect(rotor).toHaveAttribute('data-position', '1');
  await expect(motor.getByText('->')).toBeVisible();
  const colors = await motor.locator('[data-magnet]').evaluateAll((all) => all.map((el) => el.getAttribute('fill')));
  expect(colors).toEqual(['#00f', '#f00', '#f00']);

  await step(page, 2);
  await expect(bits).toHaveText('10000011');
  await expect(rotor).toHaveAttribute('data-position', '31');
  await expect(motor.getByText('<-')).toBeVisible();
  await expect(motor.locator('.state')).toHaveText('ready');
  await step(page, 1);
  expect(await reg(page, 'AL')).toBe('83');
});

test('stepper motor: the example makes a turn each way', async ({ page }) => {
  await pasteSource(page, example('stepper.asm'));
  await emulate(page);
  await page.getByRole('button', { name: 'run', exact: true }).click();
  const rotor = page.getByTestId('rotor');
  await expect(rotor).toHaveAttribute('data-position', /^1\d$/, { timeout: 15_000 });
  await expect(page.locator('[data-win=message]')).toContainText('PROGRAM HAS RETURNED CONTROL', { timeout: 40_000 });
  await expect(rotor).toHaveAttribute('data-position', '0');
});

test('robot: obeys the program and shows its ports', async ({ page }) => {
  await pasteSource(page, '#start=robot.exe#\n#make_bin#\nmov al, 4\nout 9, al\nin al, 10\nmov al, 5\nout 9, al\nmov al, 3\nout 9, al\nhlt');
  await emulate(page);
  const win = page.locator('[data-win=robot]');
  const robot = page.getByTestId('robot');
  await expect(win.locator('.ttext')).toHaveText('robot on port 9 (3 bytes)');
  expect(await win.locator('.device-robot').evaluate((el) => [el.clientWidth, el.clientHeight])).toEqual([298, 267]);
  await expect(robot).toHaveAttribute('data-at', '0,1');
  await expect(robot).toHaveAttribute('data-angle', '270');
  await step(page, 3);
  expect(await reg(page, 'AL')).toBe('08');
  await expect(page.getByTestId('robot-command')).toHaveText('00000100');
  await expect(page.getByTestId('robot-data')).toHaveText('00001000');
  await expect(page.getByTestId('robot-status')).toHaveText('00000001');
  await expect(win.locator('[data-cell="0,2"]')).toHaveAttribute('data-is', 'o');
  await step(page, 2);
  await expect(win.locator('[data-cell="0,2"]')).toHaveAttribute('data-is', '*');
  await step(page, 2);
  await expect(robot).toHaveAttribute('data-angle', '180');
  await expect(page.getByTestId('robot-status')).toHaveText('00000001');
});

test('robot: the map is edited with the tools and kept in the browser', async ({ page }) => {
  await pasteSource(page, '#start=robot.exe#\norg 100h\nret');
  await emulate(page);
  const win = page.locator('[data-win=robot]');
  const cell = (at: string) => win.locator(`[data-cell="${at}"]`);
  const robot = page.getByTestId('robot');
  await cell('5,3').click();
  await expect(cell('5,3')).toHaveAttribute('data-is', '.');
  await win.getByRole('button', { name: 'Wall' }).click();
  await expect(win.getByRole('button', { name: 'Wall' })).toHaveAttribute('aria-pressed', 'true');
  await cell('5,3').click();
  await expect(cell('5,3')).toHaveAttribute('data-is', '#');
  await win.getByRole('button', { name: 'Robot' }).click();
  await cell('3,3').click();
  await cell('3,3').click();
  await expect(robot).toHaveAttribute('data-at', '3,3');
  await expect(robot).toHaveAttribute('data-angle', '90');
  // a click beside the map chooses the eraser
  await win.locator('.device-robot').click({ position: { x: 60, y: 208 } });
  await cell('4,1').click();
  await expect(cell('4,1')).toHaveAttribute('data-is', '.');
  await cell('2,2').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Switch On All Lamps' }).click();
  await expect(win.locator('[data-is="*"]')).toHaveCount(4);

  await page.reload();
  await emulate(page);
  await expect(robot).toHaveAttribute('data-at', '3,3');
  await expect(robot).toHaveAttribute('data-angle', '90');
  await expect(cell('5,3')).toHaveAttribute('data-is', '#');
  await expect(cell('4,1')).toHaveAttribute('data-is', '.');
  await expect(win.locator('[data-is="*"]')).toHaveCount(4);
});

test('robot: the example switches on a lamp, walks on and stops at a key', async ({ page }) => {
  await pasteSource(page, example('robot.asm'));
  await emulate(page);
  await page.getByRole('button', { name: 'run', exact: true }).click();
  const win = page.locator('[data-win=robot]');
  await expect(win.locator('[data-cell="0,2"]')).toHaveAttribute('data-is', '*');
  await expect(page.getByTestId('robot')).not.toHaveAttribute('data-at', '0,1', { timeout: 20_000 });
  await page.locator('[data-win=screen]').click();
  await page.keyboard.press('q');
  await expect(page.locator('[data-win=message]')).toContainText('PROGRAM HAS RETURNED CONTROL', { timeout: 10_000 });
});

test('tiling keeps the size of a device window and all of it in view', async ({ page }) => {
  await pasteSource(page, '#start=thermometer.exe#\n#start=robot.exe#\norg 100h\nret');
  await emulate(page);
  await page.locator('.taskbar').getByRole('button', { name: /^windows/ }).click();
  await page.getByRole('menuitem', { name: 'tile', exact: true }).click();
  await expect(page.locator('[data-win=robot]')).toHaveCSS('width', '300px');
  const desk = (await page.locator('.taskbar').boundingBox())!.y;
  for (const [id, w, h] of [['robot', 300, 299], ['thermometer', 331, 565]] as const) {
    const b = (await page.locator(`[data-win=${id}]`).boundingBox())!;
    expect([b.width, b.height]).toEqual([w, h]);
    expect(b.y + b.height).toBeLessThanOrEqual(desk);
  }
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
