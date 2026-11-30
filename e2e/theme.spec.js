/**
 * Three-state colour scheme (System / Light / Dark): the Settings page, persistence, following the OS,
 * the migration from the old on/off switch, and sync between tabs.
 */
import { test, expect } from './fixtures.js';

const choice = (page, name) => page.getByRole('radio', { name });
const openSettings = async (page) => { await page.goto('/settings'); await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible(); };
const meta = (page) => page.locator('meta[name="color-scheme"]');
const stored = (page) => page.evaluate(() => localStorage.getItem('color-scheme'));

/** Perceived brightness of the page background, 0 (black) to 1 (white). Works for any CSS colour syntax. */
const pageBrightness = (page) => page.evaluate(() => {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = getComputedStyle(document.body).backgroundColor;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
});
const expectDark = async (page) => expect.poll(() => pageBrightness(page)).toBeLessThan(0.25);
const expectLight = async (page) => expect.poll(() => pageBrightness(page)).toBeGreaterThan(0.85);
const cssColorScheme = (page) => page.evaluate(() => getComputedStyle(document.documentElement).colorScheme);

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('noteburner_onboarding_complete', 'true'); });
});

test.describe('Colour scheme', () => {
  test('starts on System: nothing stored, the page follows the OS in both directions', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await openSettings(page);
    await expect(choice(page, 'System')).toBeChecked();
    await expect(meta(page)).toHaveAttribute('content', 'light dark');
    expect(await stored(page)).toBeNull();
    await expectLight(page);

    await page.emulateMedia({ colorScheme: 'dark' }); // the OS switches while the page is open
    await expectDark(page);
    await page.emulateMedia({ colorScheme: 'light' });
    await expectLight(page);
  });

  test('the header has no theme button any more: it links to Settings', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('button[data-scheme]')).toHaveCount(0);
    await page.getByRole('link', { name: 'Settings' }).click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByRole('group', { name: 'Theme' })).toBeVisible();
  });

  test('Light and Dark override the OS; System hands control back to it', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' }); // OS says dark: only an explicit choice can make it light
    await openSettings(page);
    await expectDark(page);

    await choice(page, 'Light').check();
    await expect(meta(page)).toHaveAttribute('content', 'light');
    expect(await stored(page)).toBe('light');
    expect(await cssColorScheme(page)).toBe('light');
    await expectLight(page);

    await page.emulateMedia({ colorScheme: 'light' }); // now the OS says light: only an explicit choice can make it dark
    await choice(page, 'Dark').check();
    await expect(meta(page)).toHaveAttribute('content', 'dark');
    expect(await stored(page)).toBe('dark');
    expect(await cssColorScheme(page)).toBe('dark');
    await expectDark(page);

    await choice(page, 'System').check(); // the stored choice is removed and the OS (light) applies
    await expect(meta(page)).toHaveAttribute('content', 'light dark');
    expect(await stored(page)).toBeNull();
    await expectLight(page);
  });

  test('the radios can be used with the keyboard', async ({ page }) => {
    await openSettings(page);
    await choice(page, 'System').focus();
    await page.keyboard.press('ArrowDown'); // System -> Light
    await expect(choice(page, 'Light')).toBeChecked();
    await expect(meta(page)).toHaveAttribute('content', 'light');
  });

  test('a pinned choice survives a reload and wins over the OS from the very first paint', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await openSettings(page);
    await choice(page, 'Dark').check();
    await page.reload();
    await expect(choice(page, 'Dark')).toBeChecked();
    await expect(meta(page)).toHaveAttribute('content', 'dark');
    expect(await cssColorScheme(page)).toBe('dark');
    await expectDark(page);
  });

  test('every control keeps working in dark: native form fields use the dark scheme too', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await openSettings(page);
    await choice(page, 'Dark').check();
    await page.goto('/create');
    expect(await page.locator('textarea').first().evaluate((el) => getComputedStyle(el).colorScheme)).toBe('dark');
  });

  test('the old on/off switch is migrated once: "true" becomes Dark, "false" becomes System', async ({ page, context }) => {
    await page.addInitScript(() => {
      if (!sessionStorage.getItem('seeded')) { localStorage.setItem('darkMode', 'true'); sessionStorage.setItem('seeded', '1'); }
    });
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/');
    await expect(meta(page)).toHaveAttribute('content', 'dark');
    expect(await stored(page)).toBe('dark');
    expect(await page.evaluate(() => localStorage.getItem('darkMode'))).toBeNull();
    await expectDark(page);

    const other = await context.newPage();
    await other.addInitScript(() => {
      localStorage.removeItem('color-scheme');
      if (!sessionStorage.getItem('seeded')) { localStorage.setItem('darkMode', 'false'); sessionStorage.setItem('seeded', '1'); }
    });
    await other.goto('/settings');
    await expect(choice(other, 'System')).toBeChecked();
    expect(await stored(other)).toBeNull();
    expect(await other.evaluate(() => localStorage.getItem('darkMode'))).toBeNull();
  });

  test('a change in one tab is picked up by the other open tabs', async ({ page, context }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await openSettings(page);
    const second = await context.newPage();
    await second.emulateMedia({ colorScheme: 'light' });
    await openSettings(second);

    await choice(second, 'Dark').check();
    await expect(choice(page, 'Dark')).toBeChecked();
    await expect(meta(page)).toHaveAttribute('content', 'dark');
    await expectDark(page);
  });
});
