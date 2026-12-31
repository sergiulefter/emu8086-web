import { expect, test, type Locator } from '@playwright/test';
import { readFile, stat } from 'node:fs/promises';
import { fixture, freshApp, litPixels, pasteSource } from './helpers';

test.beforeEach(async ({ page }) => freshApp(page));

async function box(l: Locator) {
  const b = await l.boundingBox();
  if (!b) throw new Error('not visible');
  return b;
}

test('T007: editor, emulator, screen, source and value viewer coexist and behave as windows', async ({ page }) => {
  await pasteSource(page, fixture('T001_professor_H.asm'));
  await page.keyboard.press('F5');
  await page.getByRole('button', { name: 'screen', exact: true }).click();
  await page.getByLabel('AL', { exact: true }).dblclick();
  for (const id of ['editor', 'emulator', 'screen', 'source', 'viewer']) {
    await expect(page.locator(`[data-win=${id}]`)).toBeVisible();
  }

  // drag the emulator by its title bar
  const emu = page.locator('[data-win=emulator]');
  const before = await box(emu);
  const title = emu.locator('.titlebar .ttext');
  const t = await box(title);
  await page.mouse.move(t.x + 20, t.y + 10);
  await page.mouse.down();
  await page.mouse.move(t.x + 80, t.y + 50, { steps: 5 });
  await page.mouse.up();
  const after = await box(emu);
  expect(Math.round(after.x - before.x)).toBe(60);
  expect(Math.round(after.y - before.y)).toBe(40);

  // focus brings a window to the front
  await page.locator('[data-win=editor] .titlebar .ttext').click();
  const zEditor = await page.locator('[data-win=editor]').evaluate((e) => Number(getComputedStyle(e).zIndex));
  const zEmu = await emu.evaluate((e) => Number(getComputedStyle(e).zIndex));
  expect(zEditor).toBeGreaterThan(zEmu);
  await expect(page.locator('[data-win=editor]')).toHaveClass(/active/);

  // resize the screen window from its bottom-right corner
  const scr = page.locator('[data-win=screen]');
  const sb = await box(scr);
  const corner = scr.locator('.rs.se');
  const cb = await box(corner);
  await page.mouse.move(cb.x + cb.width / 2, cb.y + cb.height / 2);
  await page.mouse.down();
  await page.mouse.move(cb.x - 100, cb.y - 50, { steps: 5 });
  await page.mouse.up();
  const sa = await box(scr);
  expect(Math.round(sb.width - sa.width)).toBeGreaterThan(90);

  // minimize and restore from the task bar; CPU state is unchanged
  await page.locator('.taskbar').getByRole('button', { name: /^emulator:/ }).click();
  await expect(emu).toHaveClass(/active/);
  await emu.getByRole('button', { name: 'Minimize' }).click();
  await expect(emu).toBeHidden();
  await page.locator('.taskbar').getByRole('button', { name: /emulator: noname.com_/ }).click();
  await expect(emu).toBeVisible();
  await expect(emu.locator('input[aria-label="IP"]')).toHaveValue('0100');

  // maximize / restore
  await emu.getByRole('button', { name: 'Maximize' }).click();
  const max = await box(emu);
  expect(max.x).toBe(0);
  await emu.getByRole('button', { name: 'Restore' }).click();
  expect((await box(emu)).width).toBeLessThan(max.width);

  // close and reopen the source window
  const src = page.locator('[data-win=source]');
  await page.locator('.taskbar').getByRole('button', { name: 'original source code' }).click();
  await src.getByRole('button', { name: 'Close' }).click();
  await expect(src).toHaveCount(0);
  await expect(page.locator('.taskbar').getByRole('button', { name: 'original source code' })).toHaveCount(0);
  await emu.getByRole('button', { name: 'source', exact: true }).click();
  await expect(src).toBeVisible();
  await expect(src.locator('.src-line.cur')).toHaveAttribute('data-line', '3');
});

test('menus open, navigate and run real commands', async ({ page }) => {
  await pasteSource(page, fixture('T001_professor_H.asm'));
  await page.getByRole('menuitem', { name: 'assembler' }).click();
  await page.getByRole('menuitem', { name: 'compile and load in the emulator' }).click();
  const emu = page.locator('[data-win=emulator]');
  await expect(emu).toBeVisible();
  await emu.getByRole('menuitem', { name: 'debug' }).click();
  await page.getByRole('menuitem', { name: 'single step' }).click();
  await expect(emu.locator('input[aria-label="IP"]')).toHaveValue('0103');
  await emu.getByRole('menuitem', { name: 'view' }).click();
  await page.getByRole('menuitem', { name: 'flags', exact: true }).click();
  await expect(page.getByTestId('flags')).toContainText('IF 1');
  // unsupported items are visibly disabled, not fake
  await emu.getByRole('menuitem', { name: 'virtual drive' }).click();
  await expect(page.getByRole('menuitem', { name: 'boot from virtual floppy' })).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');
});

test('dropdowns dismiss on outside clicks, repeat clicks and Escape', async ({ page }) => {
  const examples = page.getByRole('button', { name: 'examples menu' });
  const save = page.getByRole('button', { name: 'save menu' });
  const windows = page.getByRole('button', { name: /windows/ });
  const menus = page.getByRole('menu');

  await examples.click();
  await expect(menus).toBeVisible();
  await page.getByRole('heading', { level: 1 }).click();
  await expect(menus).toHaveCount(0);

  await examples.click();
  await save.click();
  await expect(menus).toHaveCount(1);
  await expect(menus.getByRole('menuitem', { name: 'save as...' })).toBeVisible();
  await save.click();
  await expect(menus).toHaveCount(0);

  await examples.focus();
  await page.keyboard.press('Enter');
  await expect(menus).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menus).toHaveCount(0);
  await expect(examples).toBeFocused();

  await windows.click();
  await menus.getByRole('menuitem', { name: 'show' }).hover();
  await expect(menus).toHaveCount(2);
  await examples.click();
  await expect(menus).toHaveCount(1);
  await expect(menus.getByRole('menuitem', { name: 'simple i/o' })).toBeVisible();
});

test('hovering across ASCII Codes keeps menu switching active', async ({ page }) => {
  const menubar = page.locator('[data-win=editor]').getByRole('menubar');
  const ascii = menubar.getByRole('menuitem', { name: 'ascii codes' });
  const help = menubar.getByRole('menuitem', { name: 'help', exact: true });
  const math = menubar.getByRole('menuitem', { name: 'math', exact: true });
  const popup = page.getByRole('menu');
  const idleBackground = await ascii.evaluate((item) => getComputedStyle(item).backgroundColor);

  await help.click();
  await expect(help).toHaveAttribute('aria-expanded', 'true');
  await expect(popup).toBeVisible();

  for (const [previous, next] of [[help, math], [math, help]]) {
    await ascii.hover();
    await expect(previous).toHaveAttribute('aria-expanded', 'false');
    await expect(popup).toBeHidden();
    await expect(previous).toHaveCSS('background-color', idleBackground);
    await expect(ascii).not.toHaveCSS('background-color', idleBackground);
    await expect(page.getByTestId('ascii-table')).toBeHidden();

    await next.hover();
    await expect(next).toHaveAttribute('aria-expanded', 'true');
    await expect(popup).toBeVisible();
    await expect(ascii).toHaveCSS('background-color', idleBackground);
  }

  await ascii.hover();
  await page.getByRole('heading', { level: 1 }).hover();
  await math.hover();
  await expect(popup).toBeHidden();
});

test('compile shows the assembler status dialog without starting the emulator', async ({ page }) => {
  await pasteSource(page, fixture('T001_professor_H.asm'));
  await page.getByRole('button', { name: 'compile', exact: true }).click();
  const st = page.getByTestId('assembler-status');
  await expect(st).toContainText('noname.com is assembled successfully into 15 bytes.');
  await expect(page.locator('[data-win=emulator]')).toBeHidden();
  await st.getByRole('button', { name: 'run' }).click();
  await expect(page.locator('[data-win=emulator]')).toBeVisible();
});

test('new file from the code template dialog', async ({ page }) => {
  await page.getByRole('button', { name: 'new', exact: true }).click();
  await page.getByText('BIN template').click();
  await page.getByRole('button', { name: 'OK' }).click();
  const text = await page.evaluate(() => (window as any).__studio.currentText());
  expect(text).toContain('#make_bin#');
});

test('an EXE program: template, variables, symbol table, saving and loading the file', async ({ page }) => {
  await page.getByRole('button', { name: 'new', exact: true }).click();
  await page.getByText('EXE template').click();
  await page.getByRole('button', { name: 'OK' }).click();
  await page.getByRole('button', { name: 'compile', exact: true }).click();
  const st = page.getByTestId('assembler-status');
  await expect(st).toContainText('noname.exe is assembled successfully into 823 bytes.');

  await page.evaluate(() => (window as any).__studio.open('symbols'));
  const symbols = page.locator('[data-win=symbols]');
  await expect(symbols.locator('tr', { hasText: 'MESSAGE' })).toContainText('DATA');
  await expect(symbols.locator('tr', { hasText: 'STACK' })).toContainText('SEGMENT');

  await st.getByRole('button', { name: 'view' }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByText('save executable file...').click()]);
  expect(download.suggestedFilename()).toBe('noname.exe');
  const file = await download.path();
  expect((await stat(file)).size).toBe(823);

  await st.getByRole('button', { name: 'run' }).click();
  await expect(page.locator('[data-win=emulator]')).toContainText('noname.exe_');
  await page.evaluate(() => (window as any).__studio.open('vars'));
  await expect(page.getByTestId('vars')).toContainText('70h, 72h, 65h, 73h, 73h'); // "press"

  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.locator('[data-win=emulator]').getByRole('button', { name: 'Load', exact: true }).click(),
  ]);
  await chooser.setFiles({ name: 'saved.exe', mimeType: 'application/octet-stream', buffer: await readFile(file) });
  await expect(page.locator('[data-win=emulator]')).toContainText('saved.exe_');
  await page.getByText('saved.exe is loaded (823 bytes).').waitFor();
});

test('the last editor stays on the task bar after Minimize or Close', async ({ page }) => {
  const editor = page.locator('[data-win=editor]');
  const task = page.locator('.taskbar').getByRole('button', { name: 'emu8086-web - noname.asm' });
  await pasteSource(page, 'org 100');

  for (const control of [editor.getByRole('button', { name: 'Minimize' }), task, editor.getByRole('button', { name: 'Close' })]) {
    await control.click();
    await expect(editor).toBeHidden();
    await expect(task).toHaveClass(/minimized/);
    await task.click();
    await expect(editor).toBeVisible();
    await expect(task).toHaveClass(/active/);
    await expect(editor.locator('.cm-content')).toBeFocused();
  }
  await page.keyboard.insertText('h');
  await expect(editor.locator('.cm-content')).toHaveText('org 100h');
});

test('closing the emulator removes its task until reopened from windows > show', async ({ page }) => {
  await pasteSource(page, fixture('T001_professor_H.asm'));
  await page.keyboard.press('F5');
  await page.keyboard.press('F8');
  await page.keyboard.press('F8');
  const emu = page.locator('[data-win=emulator]');
  await expect(emu.locator('input[aria-label="IP"]')).toHaveValue('0105');
  await emu.getByRole('button', { name: 'Close' }).click();
  await expect(emu).toHaveCount(0);
  const task = page.locator('.taskbar').getByRole('button', { name: /^emulator: noname\.com_/ });
  await expect(task).toHaveCount(0);
  await page.locator('.taskbar').getByRole('button', { name: /windows/ }).click();
  await page.getByRole('menuitem', { name: 'show' }).hover();
  await page.getByRole('menu').getByRole('menuitem', { name: 'emulator', exact: true }).click();
  await expect(task).toHaveClass(/active/);
  await expect(emu).toBeVisible();
  await expect(emu.locator('input[aria-label="IP"]')).toHaveValue('0105');
  await expect(emu).toHaveClass(/active/);
});

test('only an open screen has a task bar button', async ({ page }) => {
  await pasteSource(page, fixture('T001_professor_H.asm'));
  await page.keyboard.press('F5');
  const task = page.locator('.taskbar').getByRole('button', { name: /^emulator screen/ });
  const screen = page.locator('[data-win=screen]');
  await expect(task).toHaveCount(0);
  await page.getByRole('button', { name: 'screen', exact: true }).click();
  await screen.getByRole('button', { name: 'Minimize' }).click();
  await expect(task).toHaveClass(/minimized/);
  await task.click();
  await screen.getByRole('button', { name: 'Close' }).click();
  await expect(screen).toHaveCount(0);
  await expect(task).toHaveCount(0);
});

test('minimizing keeps execution running and closing the emulator stops it', async ({ page }) => {
  await pasteSource(page, 'org 100h\nagain: jmp again');
  await page.keyboard.press('F5');
  const emu = page.locator('[data-win=emulator]');
  await emu.getByRole('slider', { name: 'step delay' }).press('End');
  await page.keyboard.press('F9');
  await emu.getByRole('button', { name: 'Minimize' }).click();
  await expect(page.locator('.tb-status')).toHaveText('emulator: running');
  await page.locator('.taskbar').getByRole('button', { name: /^emulator:/ }).click();
  await emu.getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('.tb-status')).toHaveText('emulator: ready');
});

test('windows menu can show any closed window', async ({ page }) => {
  await page.locator('.taskbar').getByRole('button', { name: /windows/ }).click();
  await page.getByRole('menuitem', { name: 'show' }).hover();
  await page.getByRole('menuitem', { name: 'flags', exact: true }).click();
  await expect(page.locator('[data-win=flags]')).toBeVisible();
});

for (const [name, files] of [['a font', '**/*8x16.woff'], ['every font', '**/*.woff']]) {
  test(`the emulator screen shows text when ${name} cannot be loaded`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route(files, (route) => route.abort());
    await freshApp(page);
    await pasteSource(page, "org 100h\nmov ah, 0eh\nmov al, 'X'\nint 10h\nret");
    await page.getByRole('button', { name: 'emulate', exact: true }).click();
    await page.getByRole('button', { name: 'run', exact: true }).click();
    await expect(page.locator('[data-win=screen] canvas')).toBeVisible();
    await expect.poll(() => litPixels(page, 0, 0)).toBeGreaterThan(5);
    expect(errors).toEqual([]);
  });
}
