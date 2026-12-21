import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

const version = JSON.parse(readFileSync('package.json', 'utf8')).version as string;

const endpoint = 'https://api.github.com/repos/sergiulefter/emu8086-web/releases/latest';
const repo = 'https://github.com/sergiulefter/emu8086-web';

async function openAbout(page: Page) {
  await page.getByRole('button', { name: 'about', exact: true }).click();
  return page.locator('[data-win=about]');
}

test('About links the running version once and refreshes the cached release after an hour', async ({ page }) => {
  const now = Date.now();
  await page.clock.setFixedTime(now);
  let requests = 0;
  await page.route(endpoint, route => {
    const tag = ++requests === 1 ? `v${version}` : 'v99.1.0';
    return route.fulfill({ json: { tag_name: tag, draft: false, prerelease: false } });
  });
  await page.goto('/');
  const footer = page.getByRole('contentinfo');
  await expect(footer.getByRole('link', { name: 'GitHub' })).toHaveAttribute('href', repo);
  await expect(page.locator('[data-win=editor]')).toBeVisible();
  expect(requests).toBe(0);

  const about = await openAbout(page);
  const link = about.getByRole('link', { name: `v${version}`, exact: true });
  await expect(link).toHaveAttribute('href', `${repo}/releases/tag/v${version}`);
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(about.getByRole('link', { name: 'Changelog' })).toHaveAttribute('href', `${repo}/blob/v${version}/CHANGELOG.md`);
  await expect(about.getByTestId('about-version')).toHaveText(`emu8086-web v${version}`);
  await page.reload();
  await openAbout(page);
  await expect(link).toBeVisible();
  expect(requests).toBe(1);

  await about.getByRole('button', { name: 'OK' }).click();
  await page.clock.setFixedTime(now + 61 * 60 * 1000);
  await openAbout(page);
  await expect(about).toContainText('Latest release v99.1.0');
  await expect(about.getByTestId('about-version')).toHaveText(`emu8086-web ${version}`);
  await expect(about.getByRole('link', { name: 'v99.1.0' })).toHaveAttribute('href', repo + '/releases/tag/v99.1.0');
  expect(requests).toBe(2);
});

for (const failure of [403, 429, 404, 'offline', 'invalid tag'] as const) {
  test(`About handles ${failure} and backs off on reopen`, async ({ page }) => {
    let requests = 0;
    await page.route(endpoint, route => {
      requests++;
      if (failure === 'offline') return route.abort();
      if (failure === 'invalid tag') return route.fulfill({ json: { tag_name: '../other' } });
      return route.fulfill({ status: failure, json: { message: 'Unavailable' } });
    });
    await page.goto('/');
    const about = await openAbout(page);
    await page.waitForFunction(() => localStorage.getItem('emu8086-web.latestRelease') !== null);
    await about.getByRole('button', { name: 'OK' }).click();
    await openAbout(page);
    await expect(about.getByRole('link', { name: 'Releases' })).toHaveAttribute('href', repo + '/releases');
    await expect(about.getByTestId('about-version')).toHaveText(`emu8086-web ${version}`);
    expect(requests).toBe(1);
  });
}

test('the version and changelog stay visible on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.route(endpoint, route => route.fulfill({ json: { tag_name: 'v99.1.0' } }));
  await page.goto('/');
  await page.getByRole('menuitem', { name: 'help' }).click();
  await page.getByRole('menuitem', { name: 'about...' }).click();
  const about = page.locator('[data-win=about]');
  for (const name of ['v99.1.0', 'Changelog']) {
    await expect(about.getByRole('link', { name })).toBeInViewport({ ratio: 1 });
  }
});

test('the release link still works when storage is disabled', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new Error('Storage disabled'); } });
  });
  await page.route(endpoint, route => route.fulfill({ json: { tag_name: 'v4.0.0' } }));
  await page.goto('/');
  const about = await openAbout(page);
  await expect(about.getByRole('link', { name: 'v4.0.0' })).toHaveAttribute('href', repo + '/releases/tag/v4.0.0');
});
