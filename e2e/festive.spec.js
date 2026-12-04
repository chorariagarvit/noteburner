/**
 * The festive season (7 Dec 2026 to 10 Jan 2027): a Santa hat on the logo and falling snow. The date is
 * faked with the browser clock, so these run the same on any day. The snow must never get in the way:
 * it ignores clicks, is hidden from assistive technology, is off for reduced motion, and the page still
 * passes the accessibility scan with it on, in light and dark mode.
 */
import { test, expect } from './fixtures.js';
import { AxeBuilder } from '@axe-core/playwright';

const IN_SEASON = new Date(2026, 11, 8, 10, 0);
const AFTER_SEASON = new Date(2027, 0, 11, 10, 0);

const hat = (page) => page.evaluate(() => {
  const style = getComputedStyle(document.querySelector('header a[href="/"]'), '::before');
  return { content: style.content, image: style.backgroundImage };
});
const favicon = (page) => page.evaluate(() => document.querySelector('link[rel~="icon"]').getAttribute('href'));

async function open(page, path, { now, reducedMotion = 'no-preference', theme = 'light' } = {}) {
  if (now) await page.clock.setFixedTime(now);
  await page.emulateMedia({ colorScheme: theme, reducedMotion });
  await page.addInitScript((scheme) => {
    localStorage.setItem('noteburner_onboarding_complete', 'true');
    localStorage.setItem('color-scheme', scheme);
  }, theme);
  await page.goto(path, { waitUntil: 'networkidle' });
}

test.describe('festive season', () => {
  test('in the season the logo wears a hat, the tab icon too, and snow falls', async ({ page }) => {
    await open(page, '/', { now: IN_SEASON });
    await expect(page.locator('html.festive')).toHaveCount(1);
    await expect.poll(() => hat(page).then((h) => h.image)).toContain('data:image/svg+xml');
    expect(await favicon(page)).toMatch(/^data:image\/svg\+xml/);
    const snow = page.getByTestId('snowfall');
    await expect(snow).toBeAttached();
    await expect(snow).toHaveAttribute('aria-hidden', 'true');
    await expect(snow).toHaveCSS('pointer-events', 'none');
    await expect(page.locator('.snowflake')).toHaveCount(36);
    await expect(page.locator('.snowflake--star')).toHaveCount(12);   // every third one is a snowflake shape
  });

  test('snow does not block clicks: the logo still works', async ({ page }) => {
    await open(page, '/create', { now: IN_SEASON });
    await page.getByRole('link', { name: 'NoteBurner' }).first().click();
    await expect(page).toHaveURL(/\/$/);
  });

  test('before the start and after the end there is nothing', async ({ page }) => {
    for (const now of [new Date(2026, 11, 6, 23, 0), AFTER_SEASON]) {
      await open(page, '/', { now });
      await expect(page.getByTestId('snowfall')).toHaveCount(0);
      await expect(page.locator('html.festive')).toHaveCount(0);
      expect((await hat(page)).image).toBe('none');
      expect(await favicon(page)).toBe('/flame.svg');
    }
  });

  test('?festive=off switches it off in the season, ?festive=on previews it outside', async ({ page }) => {
    await open(page, '/?festive=off', { now: IN_SEASON });
    await expect(page.getByTestId('snowfall')).toHaveCount(0);
    await open(page, '/?festive=on', { now: AFTER_SEASON });
    await expect(page.getByTestId('snowfall')).toBeAttached();
    await expect.poll(() => hat(page).then((h) => h.image)).toContain('data:image/svg+xml');
  });

  test('with reduced motion the snow is not shown', async ({ page }) => {
    await open(page, '/', { now: IN_SEASON, reducedMotion: 'reduce' });
    await expect(page.getByTestId('snowfall')).toBeHidden();
  });

  for (const theme of ['light', 'dark']) {
    test(`the page with snow and hat passes the accessibility scan (${theme})`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'chromium', 'one engine is enough for an axe scan');
      for (const path of ['/', '/create']) {
        await open(page, path, { now: IN_SEASON, theme });
        await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; }' });
        const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
        const blocking = results.violations.filter((v) => ['serious', 'critical'].includes(v.impact));
        expect(blocking.map((v) => `${v.id}: ${v.help}`), `${path} (${theme})`).toEqual([]);
      }
    });
  }
});
