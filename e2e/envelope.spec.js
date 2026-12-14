/**
 * The envelope (docs/ENVELOPE_DESIGN.md), stage 1 and 2: what a recipient sees and does, the burn button, the
 * stamping on the create page and Envelope Studio (the designer) with its hand-off back to the create page.
 * Animations are driven by CSS classes and timers, so most tests run with reduced motion (the final states appear at
 * once); one runs with motion to exercise the real timeline.
 */
import { test, expect } from './fixtures.js';
import { AxeBuilder } from '@axe-core/playwright';
import { API, createMessage } from './api-helpers.js';

test.describe.configure({ timeout: 120_000 });

const HANDOFF = 'nb-envelope-design';
const readable = (page, text) => page.locator('pre', { hasText: text });   // the letter picture repeats an excerpt, so target the readable card

// No onboarding, and no "new version available" banner: the service worker can announce itself on a first visit (it
// happens in WebKit under load) and the banner then sits over the seal, which has nothing to do with the envelope.
const quiet = () => {
  localStorage.setItem('noteburner_onboarding_complete', 'true');
  sessionStorage.setItem('noteburner_update_notice_shown', '1');
};
test.beforeEach(async ({ page }) => { await page.addInitScript(quiet); });

const envelopeMessage = (request, envelope = 'cream.dots.lock.typewriter', text = 'The door code is 4471') =>
  createMessage(request, { text, body: { envelope, maxPasswordAttempts: 5 } });

async function breakSeal(page) {
  // force: with motion the seal gently pulses, which Playwright does not count as "stable"
  await page.getByRole('button', { name: 'Break the seal to open the envelope' }).click({ force: true });
  await expect(page.getByRole('dialog')).toBeVisible();
}
async function enterPassword(page, password) {
  await page.getByRole('dialog').locator('#password').fill(password);
  await page.getByRole('button', { name: 'Decrypt Message' }).click();
}

test.describe('The recipient opens an envelope', () => {
  test.use({ reducedMotion: 'reduce' });

  test('a sealed envelope replaces the unlock screen; a wrong password leaves it sealed; the right one opens it', async ({ page, request }) => {
    const m = await envelopeMessage(request);
    await page.goto(`/m/${m.token}`);
    await expect(page.getByRole('heading', { level: 1, name: 'A sealed envelope for you' })).toBeVisible();
    await expect(page.getByText('Unlock Secret Message')).toHaveCount(0);

    await breakSeal(page);
    await enterPassword(page, 'Wrong-password-1!');
    await expect(page.getByRole('alert').filter({ hasText: 'Incorrect password' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'A sealed envelope for you' })).toBeVisible();   // still sealed

    await page.getByRole('dialog').locator('#password').fill(m.password);
    await page.getByRole('button', { name: 'Decrypt Message' }).click();
    await expect(readable(page, 'The door code is 4471')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'Message Decrypted' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Burn it now' })).toBeFocused();
  });

  test('the envelope carries the sender\'s choices as CSS, and the page makes no request for them', async ({ page, request }) => {
    const m = await envelopeMessage(request, 'custom-336699.stripes.initial-Q.slab');
    const requests = [];
    page.on('request', (r) => requests.push(new URL(r.url()).pathname));
    await page.goto(`/m/${m.token}`);
    await expect(page.getByRole('button', { name: 'Break the seal to open the envelope' })).toBeVisible();
    const paper = await page.locator('.nbe').evaluate((el) => el.style.getPropertyValue('--paper'));
    expect(paper).toBe('#336699');
    expect(await page.locator('.nbe').evaluate((el) => el.style.getPropertyValue('--letter-weight'))).toBe('700');
    // before the seal is broken the page asks the server only for the link check (and the app's own start-up calls)
    expect(requests.filter((p) => p.startsWith('/api/') && !/\/meta$|\/app-token$|\/seasons$/.test(p))).toEqual([]);
    // no pictures and no fonts for the envelope (the site's own tab and app icons, which some browsers fetch, are not its)
    expect(requests.filter((p) => /\.(png|jpe?g|webp|gif|woff2?)$/.test(p) && !p.startsWith('/icons/'))).toEqual([]);
  });

  test('Burn it now destroys the letter and the link', async ({ page, request }) => {
    const m = await createMessage(request, { text: 'Read once, then burn', body: { envelope: 'kraft.linen.flame.classic', maxViews: 3 } });
    await page.goto(`/m/${m.token}`);
    await breakSeal(page);
    await enterPassword(page, m.password);
    await expect(readable(page, 'Read once, then burn')).toBeVisible();
    // with views left the message is still there until it is burned
    expect((await request.get(`${API}/messages/${m.token}/meta`)).status()).toBe(200);

    await page.getByRole('button', { name: 'Burn it now' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'This letter has burned' })).toBeVisible();
    await expect(page.getByText('Read once, then burn')).toHaveCount(0);
    await expect.poll(async () => (await request.get(`${API}/messages/${m.token}/meta`)).status()).toBe(404);
  });

  test('keyboard only: Tab to the seal, Enter, type the password, Enter', async ({ page, request }) => {
    const m = await envelopeMessage(request, 'sky.plain.key.modern', 'Keyboard secret');
    await page.goto(`/m/${m.token}`);
    await page.getByRole('button', { name: 'Break the seal to open the envelope' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByRole('dialog').locator('#password')).toBeFocused();
    await page.keyboard.type(m.password);
    await page.keyboard.press('Enter');
    await expect(readable(page, 'Keyboard secret')).toBeVisible();
    await page.keyboard.press('Enter');   // the focused "Burn it now"
    await expect(page.getByRole('heading', { level: 1, name: 'This letter has burned' })).toBeVisible();
  });

  test('Escape closes the dialog and the envelope stays sealed', async ({ page, request }) => {
    const m = await envelopeMessage(request);
    await page.goto(`/m/${m.token}`);
    await breakSeal(page);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Break the seal to open the envelope' })).toBeVisible();
  });

  test('a plain message keeps today\'s screen', async ({ page, request }) => {
    const m = await createMessage(request);
    await page.goto(`/m/${m.token}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Someone sent you a secret message' })).toBeVisible();
    await expect(page.locator('.nbe')).toHaveCount(0);
  });
});

test.describe('The real timeline (with motion)', () => {
  test.use({ reducedMotion: 'no-preference' });
  test('the seal cracks, the letter unfolds, then Burn it now runs to the end', async ({ page, request }) => {
    test.skip(test.info().project.name !== 'chromium', 'the timing is the same in every engine');
    const m = await envelopeMessage(request, 'blush.holo.star.elegant', 'Animated secret');
    await page.goto(`/m/${m.token}`);
    await breakSeal(page);
    await enterPassword(page, m.password);
    await expect(page.locator('.nbe .envelope.open')).toBeVisible();
    await expect(readable(page, 'Animated secret')).toHaveCount(0);   // not before the letter has unfolded
    await expect(page.getByRole('button', { name: 'Burn it now' })).toBeVisible({ timeout: 10_000 });
    await expect(readable(page, 'Animated secret')).toBeVisible();
    await page.getByRole('button', { name: 'Burn it now' }).click();
    await expect(page.locator('.nbe .envelope.burning')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'This letter has burned' })).toBeVisible({ timeout: 10_000 });
  });
});

test.describe('The sender', () => {
  test.use({ reducedMotion: 'reduce' });

  test('a design from Studio is offered, sent with the message, stamped and returned by /meta', async ({ page, request }) => {
    await page.addInitScript((key) => {
      if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem(key, JSON.stringify({ code: 'sky.dots.lock.typewriter', at: Date.now() })); }
    }, HANDOFF);
    await page.goto('/create');
    await expect(page.getByText('Your envelope is ready: Sky, Dots, Lock')).toBeVisible();
    expect(await page.evaluate((key) => localStorage.getItem(key), HANDOFF)).toBeNull();   // taken once, not left behind

    await page.fill('textarea[placeholder="Enter your secret message..."]', 'Sealed by the sender');
    await page.fill('input[placeholder="Enter a strong password"]', 'Sender-pass-123!');
    await page.click('button:has-text("Encrypt & Create Link")');
    await expect(page.getByRole('heading', { name: 'Message Created Successfully' })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('Envelope sealed.')).toBeVisible();
    const url = await page.locator('input[readonly]').first().inputValue();
    const token = new URL(url).pathname.split('/').pop();
    expect((await (await request.get(`${API}/messages/${token}/meta`)).json()).envelope).toBe('sky.dots.lock.typewriter');
  });

  test('without a design nothing is sent and the option can remove a chosen one', async ({ page, request }) => {
    await page.addInitScript((key) => localStorage.setItem(key, JSON.stringify({ code: 'rose.plain.star.modern', at: Date.now() })), HANDOFF);
    await page.goto('/create');
    await page.getByRole('button', { name: 'Remove the envelope' }).click();
    await expect(page.getByRole('button', { name: 'Design your envelope' })).toBeVisible();
    await page.fill('textarea[placeholder="Enter your secret message..."]', 'No envelope');
    await page.fill('input[placeholder="Enter a strong password"]', 'Sender-pass-123!');
    await page.click('button:has-text("Encrypt & Create Link")');
    await expect(page.getByRole('heading', { name: 'Message Created Successfully' })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('Envelope sealed.')).toHaveCount(0);
    const token = new URL(await page.locator('input[readonly]').first().inputValue()).pathname.split('/').pop();
    expect((await (await request.get(`${API}/messages/${token}/meta`)).json()).envelope).toBeNull();
  });

  test('an old or forged hand-off is ignored', async ({ page }) => {
    await page.addInitScript((key) => localStorage.setItem(key, JSON.stringify({ code: 'sky.dots.lock.typewriter', at: Date.now() - 3 * 3600_000 })), HANDOFF);
    await page.goto('/create');
    await expect(page.getByRole('button', { name: 'Design your envelope' })).toBeVisible();
    await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ code: '<script>alert(1)</script>', at: Date.now() })), HANDOFF);
    await page.reload();
    await expect(page.getByRole('button', { name: 'Design your envelope' })).toBeVisible();
  });
});


// ---- Stage 2b: attachments ----
const FILES = [
  { name: 'plan-q4.pdf', mimeType: 'application/pdf', buffer: Buffer.from('first file') },
  { name: 'photo-door.png', mimeType: 'image/png', buffer: Buffer.from('second file') },
];

/** Sends an envelope with files through the real create page; returns the link and the password. */
async function sendWithFiles(page, text = 'Files are inside') {
  const password = 'Sender-pass-123!';
  await page.addInitScript((key) => {
    if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem(key, JSON.stringify({ code: 'cream.linen.flame.classic', at: Date.now() })); }
  }, HANDOFF);
  await page.goto('/create');
  await expect(page.getByText('Your envelope is ready', { exact: false })).toBeVisible();
  await page.fill('textarea[placeholder="Enter your secret message..."]', text);
  await page.fill('input[placeholder="Enter a strong password"]', password);
  await page.locator('input[type="file"]').setInputFiles(FILES);
  await page.click('button:has-text("Encrypt & Create Link")');
  await expect(page.getByText('Envelope sealed.')).toBeVisible({ timeout: 60_000 });
  return { url: await page.locator('input[readonly]').first().inputValue(), password };
}

test.describe('Attachments on an envelope', () => {
  test.use({ reducedMotion: 'reduce' });

  test('a clip and a count show before the password, never a name; the pages carry the names after it', async ({ page, browser }) => {
    const { url, password } = await sendWithFiles(page);
    const recipient = await (await browser.newContext({ reducedMotion: 'reduce' })).newPage();
    await recipient.addInitScript(quiet);
    const metas = [];
    recipient.on('response', async (r) => { if (r.url().endsWith('/meta')) metas.push(await r.text()); });
    await recipient.goto(url);
    await expect(recipient.locator('.nbe .clip-tag')).toContainText('2 attachments');
    await expect(recipient.getByText('plan-q4.pdf')).toHaveCount(0);
    expect(metas.join('')).toContain('"attachments":2');
    expect(metas.join('')).not.toContain('plan-q4');

    await breakSeal(recipient);
    await enterPassword(recipient, password);
    await expect(readable(recipient, 'Files are inside')).toBeVisible();
    await expect(recipient.locator('.nbe [data-page] h3')).toHaveText(['plan-q4.pdf', 'photo-door.png']);
    await expect(recipient.getByRole('navigation', { name: 'Pages of the letter' })).toContainText('Page 1 of 3');
    await expect(recipient.getByRole('button', { name: 'Back' })).toBeDisabled();
    await recipient.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(recipient.getByRole('navigation', { name: 'Pages of the letter' })).toContainText('Page 2 of 3');
    await recipient.getByRole('button', { name: 'Back' }).click();
    await expect(recipient.getByRole('navigation', { name: 'Pages of the letter' })).toContainText('Page 1 of 3');
    await recipient.context().close();
  });

  test('a download tears its page into strips and drops it from the stack; burning takes the rest', async ({ page, browser }) => {
    const { url, password } = await sendWithFiles(page);
    const recipient = await (await browser.newContext({ reducedMotion: 'reduce', acceptDownloads: true })).newPage();
    await recipient.addInitScript(quiet);
    await recipient.goto(url);
    await breakSeal(recipient);
    await enterPassword(recipient, password);
    await expect(readable(recipient, 'Files are inside')).toBeVisible();

    const list = recipient.locator('h3:has-text("Attached Files") + p + div, h3:has-text("Attached Files")').first();
    await expect(list).toBeVisible();
    const [download] = await Promise.all([
      recipient.waitForEvent('download'),
      recipient.getByRole('button', { name: 'Download' }).first().click(),
    ]);
    expect(download.suggestedFilename()).toBe('plan-q4.pdf');
    await expect(recipient.getByRole('status').filter({ hasText: 'The page has been torn up' })).toContainText('Page 1 of 2');
    await expect(recipient.locator('.nbe .shreds .strip')).toHaveCount(10);
    await expect(recipient.locator('.nbe [data-page] h3')).toHaveText(['photo-door.png']);
    await expect(recipient.getByRole('button', { name: 'Download' })).toHaveCount(1);

    await recipient.getByRole('button', { name: 'Burn it now' }).click();
    await expect(recipient.getByRole('heading', { level: 1, name: 'This letter has burned' })).toBeVisible();
    await expect(recipient.locator('.nbe .clip-tag')).toBeHidden();
    await expect(recipient.getByRole('navigation', { name: 'Pages of the letter' })).toHaveCount(0);
    await recipient.context().close();
  });

  test('an envelope without files has no clip and no pager', async ({ page, request }) => {
    const m = await envelopeMessage(request);
    await page.goto(`/m/${m.token}`);
    await expect(page.getByRole('button', { name: 'Break the seal to open the envelope' })).toBeVisible();
    await expect(page.locator('.nbe .clip-tag')).toHaveCount(0);
    await breakSeal(page);
    await enterPassword(page, m.password);
    await expect(readable(page, 'The door code is 4471')).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Pages of the letter' })).toHaveCount(0);
  });
});

test.describe('Accessibility, attachments', () => {
    test.beforeEach(async ({}, testInfo) => { test.skip(testInfo.project.name !== 'chromium', 'axe runs on Chromium only'); });
    test.use({ reducedMotion: 'reduce' });
    test('the clip, the pages and the pager', async ({ page, browser }) => {
      const { url, password } = await sendWithFiles(page);
      const recipient = await (await browser.newContext({ reducedMotion: 'reduce' })).newPage();
      await recipient.addInitScript(quiet);
      await recipient.goto(url);
      const scan = async (label) => {
        await recipient.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; }' });
        const results = await new AxeBuilder({ page: recipient }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
        const blocking = results.violations.filter((v) => ['serious', 'critical'].includes(v.impact))
          .map((v) => `${v.id} [${v.impact}] ${v.help} | ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' ; ')}`);
        expect(blocking, label).toEqual([]);
      };
      await expect(recipient.locator('.nbe .clip-tag')).toBeVisible();
      await scan('sealed with a clip');
      await breakSeal(recipient);
      await enterPassword(recipient, password);
      await expect(readable(recipient, 'Files are inside')).toBeVisible();
      await scan('opened with pages and pager');
      await recipient.context().close();
    });
});

test.describe('Envelope Studio', () => {
  test.use({ reducedMotion: 'reduce' });
  // "Use this envelope" closes Studio's tab when the create page opened it (Firefox allows that for script-opened pages, which
  // includes the test's own); here the page must stay so the stored design can be read.
  test.beforeEach(async ({ page }) => { await page.addInitScript(() => { globalThis.close = () => {}; }); });
  const pick = (page, name) => page.locator('label').filter({ has: page.getByRole('radio', { name, exact: true }) }).click();
  const stored = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null')?.code ?? null, HANDOFF);

  test('choose paper, pattern, seal and typeface, then hand the design back', async ({ page }) => {
    await page.goto('/studio/');
    await page.getByRole('button', { name: 'Design your envelope' }).click();
    await pick(page, 'Sky');
    await page.getByRole('tab', { name: 'Pattern' }).click();
    await pick(page, 'Waves');
    await page.getByRole('tab', { name: 'Seal' }).click();
    await pick(page, 'Lock');
    await page.getByRole('tab', { name: 'Letter' }).click();
    await pick(page, 'Typewriter');
    await page.getByRole('button', { name: 'Use this envelope' }).click();
    await expect(page.getByText('Saved. Go back to NoteBurner to finish your message.')).toBeVisible();
    expect(await stored(page)).toBe('sky.waves.lock.typewriter');
  });

  test('a custom paper colour from the colour wheel, and a letter on the seal', async ({ page }) => {
    await page.goto('/studio/');
    await page.getByRole('button', { name: 'Design your envelope' }).click();
    await pick(page, 'Custom');
    await expect(page.getByRole('dialog', { name: 'Custom paper colour' })).toBeVisible();
    await page.getByLabel('Hex code').fill('#112233');
    await page.getByRole('button', { name: 'Use this colour' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('tab', { name: 'Seal' }).click();
    await pick(page, 'Initial');
    await page.getByLabel('Letter on the seal').fill('q');
    await page.getByRole('button', { name: 'Use this envelope' }).click();
    expect(await stored(page)).toBe('custom-112233.linen.initial-Q.classic');
  });

  test('a bad colour is refused and the wheel can be cancelled', async ({ page }) => {
    await page.goto('/studio/');
    await page.getByRole('button', { name: 'Design your envelope' }).click();
    await pick(page, 'Custom');
    const hex = page.getByLabel('Hex code');
    await hex.fill('#12');
    await expect(hex).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByRole('button', { name: 'Use this colour' })).toBeDisabled();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('seal it, preview as the recipient, open and burn', async ({ page }) => {
    await page.goto('/studio/');
    await page.getByRole('button', { name: 'Design your envelope' }).click();
    await page.getByRole('button', { name: 'Seal the envelope' }).click();
    await expect(page.getByText('Sealed. Press "Preview as recipient" to see how it arrives.')).toBeVisible();
    await page.getByRole('button', { name: 'Preview as recipient' }).click();
    await page.getByRole('button', { name: 'Break the seal to open the envelope' }).click();
    await page.getByRole('button', { name: 'Burn it now' }).click();
    await expect(page.getByText('Burned. Nothing is left, and the link no longer works.')).toBeVisible();
    await page.getByRole('button', { name: 'Back to designing' }).click();
    await expect(page.getByRole('button', { name: 'Use this envelope' })).toBeVisible();
  });

  test('a design passed in the address is the starting point', async ({ page }) => {
    await page.goto('/studio/#plum.grid.flower.elegant');
    await expect(page.getByRole('tab', { name: 'Paper' })).toBeVisible();   // straight into the studio
    await page.getByRole('button', { name: 'Use this envelope' }).click();
    expect(await stored(page)).toBe('plum.grid.flower.elegant');
  });

  test('the hero offers a start from any colour', async ({ page }) => {
    await page.goto('/studio/');
    await page.getByRole('button', { name: 'Start with a Mint envelope' }).click();
    await page.getByRole('button', { name: 'Use this envelope' }).click();
    expect(await stored(page)).toBe('mint.linen.flame.classic');
  });

  test('the page is in the visitor\'s language', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('noteburner_locale', 'de'));
    await page.goto('/studio/');
    await expect(page.getByRole('button', { name: 'Umschlag gestalten' }).first()).toBeVisible();
  });
});

for (const theme of ['light', 'dark']) {
  test.describe(`Accessibility, ${theme}`, () => {
    test.use({ reducedMotion: 'reduce' });
    test.beforeEach(async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'chromium', 'one engine is enough for an axe scan');
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await page.addInitScript((t) => localStorage.setItem('color-scheme', t), theme);
    });
    const scan = async (page, label) => {
      await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; }' });
      await page.waitForTimeout(300);
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      const blocking = results.violations.filter((v) => ['serious', 'critical'].includes(v.impact))
        .map((v) => `${v.id} [${v.impact}] ${v.help} | ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' ; ')}`);
      expect(blocking, `${label} (${theme})`).toEqual([]);
    };

    test('sealed, password dialog and opened envelope', async ({ page, request }) => {
      const m = await envelopeMessage(request, 'midnight.sheen.flower.elegant', 'Scanned secret');
      await page.goto(`/m/${m.token}`);
      await expect(page.getByRole('button', { name: 'Break the seal to open the envelope' })).toBeVisible();
      await scan(page, 'sealed envelope');
      await breakSeal(page);
      await scan(page, 'password dialog');
      await enterPassword(page, m.password);
      await expect(readable(page, 'Scanned secret')).toBeVisible();
      await scan(page, 'opened envelope');
      await page.getByRole('button', { name: 'Burn it now' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'This letter has burned' })).toBeVisible();
      await scan(page, 'burned envelope');
    });

    test('Studio: hero, every step, the colour wheel and the recipient preview', async ({ page }) => {
      await page.goto('/studio/');
      await scan(page, 'studio hero');
      await page.getByRole('button', { name: 'Design your envelope' }).click();
      for (const tab of ['Paper', 'Pattern', 'Seal', 'Letter']) {
        await page.getByRole('tab', { name: tab }).click();
        await scan(page, `studio ${tab}`);
      }
      await page.getByRole('tab', { name: 'Paper' }).click();
      await page.locator('label').filter({ has: page.getByRole('radio', { name: 'Custom', exact: true }) }).click();
      await scan(page, 'colour wheel');
      await page.getByRole('button', { name: 'Cancel' }).click();
      await page.getByRole('button', { name: 'Preview as recipient' }).click();
      await scan(page, 'studio preview');
    });

    test('the create page with an envelope chosen, and after sending', async ({ page }) => {
      await page.addInitScript((key) => { if (!sessionStorage.getItem('s')) { sessionStorage.setItem('s', '1'); localStorage.setItem(key, JSON.stringify({ code: 'forest.checks.star.slab', at: Date.now() })); } }, HANDOFF);
      await page.goto('/create');
      await expect(page.getByText('Your envelope is ready', { exact: false })).toBeVisible();
      await scan(page, 'create page');
      await page.fill('textarea[placeholder="Enter your secret message..."]', 'Scanned');
      await page.fill('input[placeholder="Enter a strong password"]', 'Sender-pass-123!');
      await page.click('button:has-text("Encrypt & Create Link")');
      await expect(page.getByText('Envelope sealed.')).toBeVisible({ timeout: 30_000 });
      await scan(page, 'sent with an envelope');
    });
  });
}
