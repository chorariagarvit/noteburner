/**
 * The browser extension popup follows the system light/dark setting by default, can be pinned with its
 * button (System, Light, Dark), and keeps the choice. The real popup.html runs here with a small stand-in
 * for the extension APIs.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { test, expect } from '@playwright/test';

const POPUP = pathToFileURL(path.resolve('extension/popup.html')).href;

/** Opens the popup with `stored` as the contents of chrome.storage.sync; `window.__saved` records what it writes. */
const ICON = `data:image/png;base64,${fs.readFileSync(path.resolve('extension/icons/icon128.png')).toString('base64')}`;

async function openPopup(page, stored = {}, local = {}) {
  await page.addInitScript(([initial, localInitial, icon]) => {
    const data = { ...initial };
    const localData = { ...localInitial };
    window.__saved = {};
    window.__local = localData;      // chrome.storage.local, for what the festive code remembers
    window.__icon = null;            // what the toolbar icon was set to
    window.__tabs = [];              // the tabs the popup opened
    window.__messages = [];          // what the popup asked the background script to do
    window.chrome = {
      storage: {
        sync: {
          get: (keys, callback) => callback(Object.fromEntries(keys.filter((k) => k in data).map((k) => [k, data[k]]))),
          set: (values) => { Object.assign(data, values); Object.assign(window.__saved, values); },
        },
        local: {
          get: async (key) => (key in localData ? { [key]: localData[key] } : {}),
          set: async (values) => { Object.assign(localData, values); },
        },
      },
      tabs: { query: async () => [], create: (tab) => { window.__tabs.push(tab); } },
      scripting: { executeScript: async () => [] },
      action: { setIcon: async (arg) => { window.__icon = arg; } },
      runtime: { sendMessage: (m) => { window.__messages.push(m); }, getManifest: () => ({ version: '9.9.9' }), getURL: () => icon },
    };
  }, [stored, local, ICON]);
  await page.goto(POPUP);
}

const isDark = (page) => page.evaluate(() => document.body.classList.contains('dark-mode'));
const toggle = (page) => page.locator('#darkModeToggle');

test('the footer shows the extension version', async ({ page }) => {
  await openPopup(page);
  await expect(page.locator('#versionLabel')).toHaveText('v9.9.9');
});

test.describe('Extension popup colour scheme', () => {
  test('follows a dark system by default', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await openPopup(page);
    await expect.poll(() => isDark(page)).toBe(true);
    await expect(toggle(page)).toHaveAttribute('aria-label', /System/);
  });

  test('follows a light system by default', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await openPopup(page);
    await expect.poll(() => isDark(page)).toBe(false);
  });

  test('changes live when the system changes while it is open', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await openPopup(page);
    await expect.poll(() => isDark(page)).toBe(false);
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect.poll(() => isDark(page)).toBe(true);
  });

  test('the button cycles System, Light, Dark and saves each choice', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await openPopup(page);
    await expect.poll(() => isDark(page)).toBe(true);

    await toggle(page).click();                       // Light: pinned light even on a dark system
    await expect(toggle(page)).toHaveAttribute('aria-label', /Light/);
    expect(await isDark(page)).toBe(false);
    expect(await page.evaluate(() => window.__saved.colorScheme)).toBe('light');

    await toggle(page).click();                       // Dark
    await expect(toggle(page)).toHaveAttribute('aria-label', /Dark/);
    expect(await isDark(page)).toBe(true);

    await toggle(page).click();                       // back to System, which is dark here
    await expect(toggle(page)).toHaveAttribute('aria-label', /System/);
    expect(await isDark(page)).toBe(true);
    expect(await page.evaluate(() => window.__saved.colorScheme)).toBe('system');
  });

  test('a saved Light stays light on a dark system', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await openPopup(page, { colorScheme: 'light' });
    await expect(toggle(page)).toHaveAttribute('aria-label', /Light/);
    expect(await isDark(page)).toBe(false);
  });

  test('the old darkMode setting still gives dark', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await openPopup(page, { darkMode: true });
    await expect.poll(() => isDark(page)).toBe(true);
  });

  test('the dark popup really uses dark colours and dark native controls', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await openPopup(page);
    await expect.poll(() => isDark(page)).toBe(true);
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe('dark');
    const background = await page.evaluate(() => getComputedStyle(document.querySelector('.container')).backgroundColor);
    expect(background).toBe('rgb(31, 41, 55)');
  });
});


// ---- Send in an envelope, and the festive look ----

const API = 'https://api.noteburner.work';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

/** Answers the NoteBurner API for the popup; `seasons` is what /api/seasons says. Returns the requests it saw. */
async function fakeApi(page, { seasons = [], off = [] } = {}) {
  const seen = [];
  await page.route(`${API}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    seen.push({ path: url.pathname, method: request.method(), token: request.headers()['x-app-token'], body: request.postData() });
    const json = (status, body) => route.fulfill({ status, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (url.pathname === '/api/app-token') return json(200, { token: 'signed.token' });
    if (url.pathname === '/api/seasons') return json(200, { seasons, off });
    if (url.pathname === '/api/messages') return json(201, { success: true, token: 'tok123', url: 'https://noteburner.work/m/tok123' });
    return json(404, {});
  });
  return seen;
}

test.describe('Extension popup: send in an envelope', () => {
  test('is off at first; switching it on shows the four lists with the website\'s choices and a live preview', async ({ page }) => {
    await fakeApi(page);
    await openPopup(page);
    await expect(page.locator('#envelopeOn')).not.toBeChecked();
    await expect(page.locator('#envelopeOptions')).toBeHidden();
    await page.locator('#envelopeOn').check();
    await expect(page.locator('#envelopeOptions')).toBeVisible();
    await expect(page.locator('#envelopePaper option')).toHaveCount(28);
    await expect(page.locator('#envelopePattern option')).toHaveCount(17);
    await expect(page.locator('#envelopeSeal option')).toHaveCount(5);
    await expect(page.locator('#envelopeFont option')).toHaveCount(6);
    await page.selectOption('#envelopePaper', 'midnight');
    expect(await page.locator('#envelopePreview').evaluate((el) => el.style.getPropertyValue('--paper'))).toBe('#2b3a55');
    await expect(page.getByRole('link', { name: 'More choices in Envelope Studio' })).toHaveAttribute('href', 'https://noteburner.work/studio/');
  });

  test('the choice is saved with the other settings and shown again next time', async ({ page }) => {
    await fakeApi(page);
    await openPopup(page);
    await page.locator('#envelopeOn').check();
    await page.selectOption('#envelopePaper', 'sky');
    await page.selectOption('#envelopeSeal', 'lock');
    expect(await page.evaluate(() => window.__saved.envelope)).toEqual({ on: true, paper: 'sky', pattern: 'linen', seal: 'lock', font: 'classic' });

    const again = await page.context().newPage();
    await fakeApi(again);
    await openPopup(again, { envelope: { on: true, paper: 'sky', pattern: 'dots', seal: 'lock', font: 'slab' } });
    await expect(again.locator('#envelopeOn')).toBeChecked();
    await expect(again.locator('#envelopePaper')).toHaveValue('sky');
    await expect(again.locator('#envelopeFont')).toHaveValue('slab');
    await expect(again.locator('#envelopeOptions')).toBeVisible();
  });

  test('a stored choice that is not on the lists is ignored', async ({ page }) => {
    await fakeApi(page);
    await openPopup(page, { envelope: { on: true, paper: '<script>', pattern: 'nope', seal: 'initial', font: 5 } });
    await expect(page.locator('#envelopePaper')).toHaveValue('kraft');
    await expect(page.locator('#envelopeSeal')).toHaveValue('flame');
  });

  test('creating a message with an envelope sends the design code, and says so; without it nothing extra is sent', async ({ page }) => {
    const seen = await fakeApi(page);
    await openPopup(page);
    await page.fill('#messageInput', 'a secret');
    await page.fill('#passwordInput', 'a-long-password-1');
    await page.locator('#envelopeOn').check();
    await page.selectOption('#envelopePaper', 'blush');
    await page.selectOption('#envelopePattern', 'stars');
    await page.selectOption('#envelopeSeal', 'star');
    await page.selectOption('#envelopeFont', 'elegant');
    await page.click('#createBtn');
    await expect(page.locator('#resultSection')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('#resultEnvelope')).toBeVisible();
    const created = JSON.parse(seen.find((r) => r.path === '/api/messages').body);
    expect(created.envelope).toBe('blush.stars.star.elegant');

    await page.locator('#envelopeOn').uncheck();
    await page.fill('#messageInput', 'another secret');
    await page.click('#createBtn');
    await expect(page.locator('#resultSection')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('#resultEnvelope')).toBeHidden();
    const plain = JSON.parse(seen.filter((r) => r.path === '/api/messages').at(-1).body);
    expect('envelope' in plain).toBe(false);
  });
});

test.describe('Extension popup: the festive look', () => {
  test('in the season: a hat on the logo, snow that ignores clicks and is hidden from assistive technology, and a festive toolbar icon', async ({ page }) => {
    await page.clock.setFixedTime(new Date(2026, 11, 25, 12));
    await fakeApi(page);
    await openPopup(page);
    await expect(page.locator('body')).toHaveClass(/festive-christmas/);
    const snow = page.locator('.snowfall');
    await expect(snow).toHaveAttribute('aria-hidden', 'true');
    await expect(snow.locator('.snowflake')).toHaveCount(24);
    expect(await snow.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe('none');
    expect(await page.locator('.logo .icon').evaluate((el) => getComputedStyle(el, '::before').content)).toBe('""');   // the hat
    await expect.poll(() => page.evaluate(() => Object.keys(window.__icon?.imageData ?? {}).join(','))).toBe('16,32,48,128');
  });

  test('outside the season: none of it, and no icon change', async ({ page }) => {
    await page.clock.setFixedTime(new Date(2026, 5, 15, 12));
    await fakeApi(page);
    await openPopup(page);
    await expect(page.locator('#versionLabel')).toHaveText('v9.9.9');
    await page.waitForTimeout(500);
    await expect(page.locator('body')).not.toHaveClass(/festive/);
    await expect(page.locator('.snowfall')).toHaveCount(0);
    expect(await page.evaluate(() => window.__icon)).toBeNull();
  });

  test('the snow is off for reduced motion, and the stylesheet is only loaded in the season', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.clock.setFixedTime(new Date(2026, 11, 25, 12));
    await fakeApi(page);
    await openPopup(page);
    await expect(page.locator('.snowfall')).toHaveCount(1);
    await expect(page.locator('.snowfall')).toBeHidden();

    const off = await page.context().newPage();
    await off.clock.setFixedTime(new Date(2026, 5, 15, 12));
    await fakeApi(off);
    await openPopup(off);
    await off.waitForTimeout(300);
    await expect(off.locator('link[href="festive.css"]')).toHaveCount(0);
  });

  test('it asks the API for the dates (with an app token), remembers them, and follows a switch-off from the server', async ({ page }) => {
    await page.clock.setFixedTime(new Date(2026, 11, 25, 12));
    const off = [{ season: 'christmas', starts_on: '2026-12-07', ends_on: '2027-01-10' }];
    const seen = await fakeApi(page, { seasons: [], off });   // the server switches this year's Christmas off
    await openPopup(page);
    await expect.poll(() => seen.some((r) => r.path === '/api/seasons')).toBe(true);
    // a token is asked for first, and the dates are asked for with one (the test setup swaps the token's value, so only its presence is checked)
    expect(seen.findIndex((r) => r.path === '/api/app-token')).toBeLessThan(seen.findIndex((r) => r.path === '/api/seasons'));
    expect(seen.find((r) => r.path === '/api/seasons').token).toBeTruthy();
    await expect.poll(() => page.evaluate(() => window.__local['nb-festive-seasons']?.off?.length)).toBe(1);

    // next time the popup opens, the switch-off is what it believes, so Christmas is off on Christmas Day
    const next = await page.context().newPage();
    await next.clock.setFixedTime(new Date(2026, 11, 25, 12));
    await fakeApi(next);
    await openPopup(next, {}, { 'nb-festive-seasons': { fetchedAt: Date.now(), seasons: [], off } });
    await next.waitForTimeout(500);
    await expect(next.locator('body')).not.toHaveClass(/festive/);
  });
});

// ---- the hand-off to the website when the human check is required ----

test.describe('Extension popup: the human check hand-off', () => {
  /** Answers the API the way production does today: the token endpoint wants a Turnstile check the popup cannot solve. */
  async function challengeApi(page) {
    await page.route(`${API}/**`, async (route) => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      return route.fulfill({ status: 403, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify({ error: 'A quick verification is required.', code: 'CHALLENGE_REQUIRED', siteKey: 'x' }) });
    });
  }

  const handOffs = (page) => page.evaluate(() => window.__messages.filter((m) => m.action === 'handOff'));

  test('the background script is asked to open the website with the text and the chosen envelope', async ({ page }) => {
    await challengeApi(page);
    await openPopup(page);
    await page.fill('#messageInput', 'a secret & more');
    await page.fill('#passwordInput', 'a-long-password-1');
    await page.locator('#envelopeOn').check();
    await page.selectOption('#envelopePaper', 'blush');
    await page.selectOption('#envelopePattern', 'stars');
    await page.selectOption('#envelopeSeal', 'star');
    await page.selectOption('#envelopeFont', 'elegant');
    await page.click('#createBtn');
    await expect.poll(async () => (await handOffs(page)).length).toBe(1);
    // exactly these fields: the password is never part of the hand-off
    expect(await handOffs(page)).toEqual([{ action: 'handOff', text: 'a secret & more', envelope: 'blush.stars.star.elegant' }]);
    expect(await page.evaluate(() => window.__tabs.length)).toBe(0);
  });

  test('without an envelope only the text is handed over', async ({ page }) => {
    await challengeApi(page);
    await openPopup(page);
    await page.fill('#messageInput', 'plain');
    await page.fill('#passwordInput', 'a-long-password-1');
    await page.click('#createBtn');
    await expect.poll(async () => (await handOffs(page)).length).toBe(1);
    expect(await handOffs(page)).toEqual([{ action: 'handOff', text: 'plain', envelope: null }]);
  });
});
