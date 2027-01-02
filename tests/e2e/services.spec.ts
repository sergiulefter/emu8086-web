// Command-line parameters, printer services, "stop on condition" and DQ/DT variables, through the windows.
import { expect, test, type Page } from '@playwright/test';
import { freshApp, pasteSource, reg } from './helpers';

test.beforeEach(async ({ page }) => freshApp(page));

const emulate = (page: Page) => page.locator('[data-win=editor]').getByRole('button', { name: 'emulate' }).click();
const run = (page: Page) => page.getByRole('button', { name: 'run', exact: true }).click();
const menu = async (page: Page, name: string, item: string) => {
  await page.locator('[data-win=emulator]').getByRole('menuitem', { name, exact: true }).click();
  await page.getByRole('menuitem', { name: item }).click();
};

test('command line parameters: the program sees them after the reload', async ({ page }) => {
  await pasteSource(page, 'org 100h\nmov si, 80h\nmov cl, [si]\nmov ch, 0\njcxz e\nn: inc si\nmov dl, [si]\nmov ah, 2\nint 21h\nloop n\ne: ret');
  await emulate(page);
  const dialog = page.locator('[data-win=params]');
  const input = dialog.getByLabel('command line parameters');
  await menu(page, 'file', 'set command line parameters');
  await expect(input).toBeFocused();
  await page.keyboard.type('p1 p2 /x');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  const question = page.locator('[data-win=confirm]');
  await expect(question).toContainText('reload: "noname p1 p2 /x" ?');
  await question.getByRole('button', { name: 'yes' }).click();
  await run(page);
  await expect(page.locator('[data-win=message]')).toContainText('PROGRAM HAS RETURNED CONTROL');
  expect(await page.evaluate(() => {
    const { mem } = (window as unknown as { __studio: { session: { machine: { mem: { bytes: Uint8Array } } } } }).__studio.session.machine;
    return String.fromCharCode(...Array.from({ length: 9 }, (_, i) => mem.bytes[0xb8000 + 2 * i]));
  })).toBe(' p1 p2 /x');

  // the dialog shows them again, Escape changes nothing and cancel removes them
  await menu(page, 'file', 'set command line parameters');
  await expect(input).toHaveValue('p1 p2 /x');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await menu(page, 'file', 'set command line parameters');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(question).toContainText('reload: "noname" ?');
  await question.getByRole('button', { name: 'yes' }).click();
  await menu(page, 'file', 'set command line parameters');
  await expect(input).toHaveValue('');
});

test('stop on condition: the run stops and the window turns red', async ({ page }) => {
  await pasteSource(page, 'org 100h\nmov ax, 1\nmov bx, 2\nl: inc ax\ncmp ax, 9\nadd bx, 3\njmp l\nv db 7');
  await emulate(page);
  await menu(page, 'debug', 'stop on condition...');
  const win = page.locator('[data-win=condition]');
  const body = page.getByTestId('condition');
  const color = () => body.evaluate((el) => getComputedStyle(el).backgroundColor);
  const grey = await color();
  await win.getByLabel('expression').fill('5');
  await run(page);
  await expect(win).toContainText('the condition is true');
  expect(await color()).toBe('rgb(255, 0, 0)');
  expect([await reg(page, 'AL'), await reg(page, 'IP')]).toEqual(['05', '0107']);
  await expect(page.locator('.emu-status')).toContainText('the condition is true');

  // a byte in memory, with the address of a variable
  await win.getByLabel('operand').selectOption('byte at:');
  expect(await color()).toBe(grey);
  await win.getByLabel('address').fill('v');
  await win.getByLabel('expression').fill('7');
  await win.getByLabel('condition').selectOption('>=');
  await page.getByRole('button', { name: 'single step' }).click();
  await expect(win).toContainText('the condition is true');
  await win.getByLabel('expression').fill('FFh');
  await expect(win.locator('.hint.wrong')).toBeVisible();

  // everything fits in the window
  expect(await body.evaluate((el) => [el.scrollWidth <= el.clientWidth, el.scrollHeight <= el.clientHeight])).toEqual([true, true]);
  // it works only while the window is open
  await win.getByLabel('operand').selectOption('AX');
  await win.getByLabel('expression').fill('20');
  await win.getByRole('button', { name: 'Close' }).click();
  await run(page);
  await expect.poll(async () => parseInt(await reg(page, 'AL'), 16) + parseInt(await reg(page, 'AH'), 16)).toBeGreaterThan(40);
  await run(page);

  const popup = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'aux' }).click();
  await page.getByRole('menuitem', { name: 'stop on condition' }).click();
  await win.getByRole('button', { name: 'help' }).click();
  expect(new URL((await popup).url()).pathname).toContain('/documentation/stop_on_condition');
});

test('INT 21h/05h and INT 17h open the virtual printer and print on it', async ({ page }) => {
  await pasteSource(page, "org 100h\nmov ah, 5\nmov dl, 'H'\nint 21h\nmov ax, 'i'\nmov dx, 0\nint 17h\nret");
  await emulate(page);
  await expect(page.locator('[data-win=printer]')).toBeHidden();
  await run(page);
  await expect(page.getByTestId('paper')).toHaveText('Hi');
  await expect(page.locator('[data-win=message]')).toContainText('PROGRAM HAS RETURNED CONTROL');
});

test('variables of DQ and DT are shown and edited with all their digits', async ({ page }) => {
  await pasteSource(page, 'org 100h\nret\nq dq 123456789ABCDEF0h\nt dt 1234567890');
  await emulate(page);
  await page.locator('[data-win=emulator]').getByRole('button', { name: 'vars' }).click();
  const vars = page.locator('[data-win=vars]');
  await expect(page.getByTestId('vars')).toContainText('123456789ABCDEF0h');
  await expect(page.getByTestId('vars')).toContainText('00000000001234567890h');
  await vars.getByRole('button', { name: 'edit' }).click();
  await page.keyboard.type('18446744073709551615');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('vars')).toContainText('FFFFFFFFFFFFFFFFh');
});
