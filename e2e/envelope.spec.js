/**
 * The envelope (docs/ENVELOPE_DESIGN.md), stage 1 and 2: what a recipient sees and does, the burn button, the
 * stamping on the create page and Envelope Studio (the designer) with its hand-off back to the create page.
 * Animations are driven by CSS classes and timers, so most tests run with reduced motion (the final states appear at
 * once); one runs with motion to exercise the real timeline.
 */
import { test, expect } from './fixtures.js';
import { AxeBuilder } from '@axe-core/playwright';
import { API, createMessage, newUser, randomIp } from './api-helpers.js';
import { PAPERS, GLYPHS } from '../frontend/src/envelope/choices.js';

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
/** A modal dialog is in the middle of the screen, not in a corner (its centre is near the viewport's centre). */
async function expectCentred(page) {
  const box = await page.getByRole('dialog').boundingBox();
  const view = page.viewportSize();
  expect(Math.abs(box.x + box.width / 2 - view.width / 2), 'horizontally centred').toBeLessThan(24);
  expect(Math.abs(box.y + box.height / 2 - view.height / 2), 'vertically centred').toBeLessThan(view.height * 0.25);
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
    await expectCentred(page);   // the password dialog sits in the middle of the screen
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
    await page.reload();   // a reload must not lose the chosen envelope
    await expect(page.getByText('Your envelope is ready: Sky, Dots, Lock')).toBeVisible();

    await page.fill('textarea[placeholder="Enter your secret message..."]', 'Sealed by the sender');
    await page.fill('input[placeholder="Enter a strong password"]', 'Sender-pass-123!');
    await page.click('button:has-text("Encrypt & Create Link")');
    await expect(page.getByRole('heading', { name: 'Message Created Successfully' })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('Envelope sealed.')).toBeVisible();
    expect(await page.evaluate((key) => localStorage.getItem(key), HANDOFF)).toBeNull();   // used: not left behind for the next message
    const url = await page.locator('input[readonly]').first().inputValue();
    const token = new URL(url).pathname.split('/').pop();
    expect((await (await request.get(`${API}/messages/${token}/meta`)).json()).envelope).toBe('sky.dots.lock.typewriter');
  });

  test('an envelope from the extension\'s fallback (#text=...&envelope=...) is offered, prefilled and stripped from the address; an unknown one is ignored', async ({ page }) => {
    await page.goto('/create#text=Hello%20from%20the%20popup&envelope=blush.stars.star.elegant');
    await expect(page.locator('#message')).toHaveValue('Hello from the popup');
    await expect(page.getByText('Your envelope is ready: Blush, Stars, Star')).toBeVisible();
    await expect(page.getByTestId('envelope-preview')).toBeVisible();
    expect(page.url()).not.toContain('envelope');
    expect(page.url()).not.toContain('Hello');

    for (const bad of ['nonsense', 'blush.stars.star', '%3Cscript%3E', 'blush.stars.star.elegant.extra']) {
      await page.goto('about:blank');   // the address was stripped to /create, so a hash-only change would not reload the page
      await page.goto(`/create#text=Only%20text&envelope=${bad}`);
      await expect(page.locator('#message')).toHaveValue('Only text');
      await expect(page.getByRole('button', { name: 'Design your envelope' })).toBeVisible();   // no envelope chosen
      await expect(page.getByTestId('envelope-preview')).toHaveCount(0);
    }
  });

  test('the create form shows the chosen envelope itself: its paper and seal, still, and hidden from assistive technology', async ({ page }) => {
    await page.addInitScript((key) => localStorage.setItem(key, JSON.stringify({ code: 'sky.dots.lock.typewriter', at: Date.now() })), HANDOFF);
    await page.goto('/create');
    const preview = page.getByTestId('envelope-preview');
    await expect(preview).toBeVisible();
    await expect(preview).toHaveAttribute('aria-hidden', 'true');
    expect(await preview.locator('.nbe').evaluate((el) => el.style.getPropertyValue('--paper'))).toBe(PAPERS.sky);
    await expect(preview.locator('.nbe .seal-half.r path.wax-glyph')).toHaveAttribute('d', GLYPHS.lock);
    await expect(preview.locator('.nbe button.seal-button')).toBeDisabled();        // a picture, not a control
    await expect(preview.locator('.nbe .envelope.stamping, .nbe .envelope.open')).toHaveCount(0);

    // on a wide screen it fills the right of the box; on a phone it sits under the text (the phone projects start phone-sized, so set the size)
    await page.setViewportSize({ width: 1000, height: 900 });
    await expect(preview).toBeVisible();
    const text = await page.getByRole('heading', { name: 'Make it an envelope' }).boundingBox();
    const wide = await preview.boundingBox();
    expect(wide.x).toBeGreaterThan(text.x + 250);
    await page.setViewportSize({ width: 390, height: 900 });
    const buttons = await page.getByRole('button', { name: 'Remove the envelope' }).boundingBox();
    const narrow = await preview.boundingBox();
    expect(narrow.y).toBeGreaterThan(buttons.y);
    expect(narrow.x + narrow.width).toBeLessThanOrEqual(390);                        // nothing sticks out sideways

    await page.getByRole('button', { name: 'Remove the envelope' }).click();
    await expect(preview).toHaveCount(0);
    await expect(page.locator('.nbe')).toHaveCount(0);
  });

  test('the picture is downloaded only once an envelope is chosen', async ({ page }) => {
    const chunks = [];
    page.on('request', (r) => { const m = /\/src\/envelope\/(EnvelopePreview|EnvelopeScene)\./.exec(r.url()); if (m) chunks.push(m[1]); });
    await page.goto('/create');
    await expect(page.getByRole('button', { name: 'Design your envelope' })).toBeVisible();
    await page.waitForTimeout(500);
    expect(chunks, 'no envelope chosen: nothing of the picture is fetched').toEqual([]);

    await page.addInitScript((key) => localStorage.setItem(key, JSON.stringify({ code: 'rose.plain.star.modern', at: Date.now() })), HANDOFF);
    await page.reload();
    await expect(page.getByTestId('envelope-preview').locator('.nbe')).toBeVisible();
    expect(chunks).toEqual(expect.arrayContaining(['EnvelopePreview', 'EnvelopeScene']));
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

  test('a group message: every link arrives in the same envelope, and the sender sees it stamped', async ({ page, browser }) => {
    await page.addInitScript((key) => {
      if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem(key, JSON.stringify({ code: 'peach.waves.key.modern', at: Date.now() })); }
    }, HANDOFF);
    await page.goto('/create');
    await page.check('#group-message');
    await expect(page.getByText('Your envelope is ready: Peach, Waves, Key')).toBeVisible();   // the option stays for a group
    await page.fill('#recipient-count', '2');
    await page.fill('textarea[placeholder="Enter your secret message..."]', 'For the whole team');
    await page.fill('input[placeholder="Enter a strong password"]', 'Sender-pass-123!');
    await page.click('button:has-text("Encrypt & Create Link")');
    await expect(page.getByText('Envelope sealed.')).toBeVisible({ timeout: 30_000 });
    expect(await page.evaluate((key) => localStorage.getItem(key), HANDOFF)).toBeNull();   // used
    const links = (await page.locator('div.font-mono').allTextContents()).map((t) => t.trim()).filter((t) => /\/m\/[A-Za-z0-9_-]{32}$/.test(t));
    expect(links).toHaveLength(2);

    for (const url of links) {
      const recipient = await (await browser.newContext({ reducedMotion: 'reduce' })).newPage();
      await recipient.addInitScript(quiet);
      await recipient.goto(new URL(url).pathname);
      await expect(recipient.getByRole('heading', { level: 1, name: 'A sealed envelope for you' })).toBeVisible();
      expect(await recipient.locator('.nbe').evaluate((el) => el.style.getPropertyValue('--paper'))).toBe(PAPERS.peach);
      await recipient.context().close();
    }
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

  test('each part is downloaded only when it is needed: pages and pager for files, burning once open, stamping never', async ({ page, browser, request }) => {
    const seen = (pg) => { const urls = []; pg.on('request', (r) => { const m = /\/src\/envelope\/(AttachmentPages|PagePager|BurnLayer|StampLayer)\./.exec(r.url()); if (m) urls.push(m[1]); }); return urls; };

    // a letter with no files: nothing of the pages, the pager or the stamping, and the burning only after it is opened
    const plain = await envelopeMessage(request);
    const plainSeen = seen(page);
    await page.goto(`/m/${plain.token}`);
    await expect(page.getByRole('button', { name: 'Break the seal to open the envelope' })).toBeVisible();
    expect(plainSeen, 'sealed').toEqual([]);
    await breakSeal(page);
    await enterPassword(page, plain.password);
    await expect(readable(page, 'The door code is 4471')).toBeVisible();
    await expect.poll(() => plainSeen).toEqual(['BurnLayer']);

    // a letter with files: the pages and the clip as soon as the envelope shows, the pager and the burning once it is open
    const { url, password } = await sendWithFiles(page);
    const recipient = await (await browser.newContext({ reducedMotion: 'reduce' })).newPage();
    await recipient.addInitScript(quiet);
    const fileSeen = seen(recipient);
    await recipient.goto(url);
    await expect(recipient.locator('.nbe .clip-tag')).toContainText('2 attachments');
    expect(fileSeen).toContain('AttachmentPages');
    expect(fileSeen).not.toContain('BurnLayer');
    expect(fileSeen).not.toContain('PagePager');
    await breakSeal(recipient);
    await enterPassword(recipient, password);
    await expect(recipient.getByRole('navigation', { name: 'Pages of the letter' })).toBeVisible();
    expect(fileSeen).toEqual(expect.arrayContaining(['AttachmentPages', 'PagePager', 'BurnLayer']));
    expect(fileSeen).not.toContain('StampLayer');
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


// ---- Stage 2c: your own seal ----
const STAR_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200"><path d="M100 10l24 70h74l-60 44 23 70-61-43-61 43 23-70-60-44h74z" fill="#222"/></svg>';
const svgFile = { name: 'star.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(STAR_SVG) };
const OWN_HASH = '/studio/#cream.linen.flame.classic';

/** A signed-in browser: the same session token the site keeps after login. */
async function signedIn(page, request) {
  const user = await newUser(request);
  await page.addInitScript((token) => localStorage.setItem('sessionToken', token), user.token);
  return user;
}
const waxMark = (page) => page.locator('.nbe .seal-half.r path.wax-glyph');
async function openSealTab(page) {
  await page.goto(OWN_HASH);
  await page.getByRole('tab', { name: 'Seal' }).click();
}
async function saveStar(page) {
  await page.locator('#own-seal-file').setInputFiles(svgFile);
  await expect(page.getByRole('img', { name: 'How your seal will look' })).toBeVisible();
  await page.getByRole('button', { name: 'Save this seal' }).click();
  await expect(page.getByText('Your seal is saved and chosen.')).toBeVisible();
}

test.describe('Your own seal', () => {
  test.use({ reducedMotion: 'reduce' });
  test.beforeEach(async ({ page }) => { await page.addInitScript(() => { globalThis.close = () => {}; }); });

  test('signed out: the panel asks for a sign-in and offers no seal of your own', async ({ page }) => {
    await openSealTab(page);
    await expect(page.getByText('Sign in with a confirmed email address to use your own seal.')).toBeVisible();
    await expect(page.getByRole('radio', { name: 'Your seal' })).toHaveCount(0);
    await expect(page.locator('#own-seal-file')).toHaveCount(0);
  });

  test('a picture becomes an outline: preview, save, it is chosen, and Use this envelope carries its id', async ({ page, request }) => {
    await signedIn(page, request);
    await openSealTab(page);
    await saveStar(page);
    await expect(page.getByRole('radio', { name: 'Your seal' })).toBeChecked();
    const mark = await waxMark(page).getAttribute('d');
    expect(mark).toMatch(/^M[\d. L]+Z/);
    expect(mark).not.toContain('NaN');
    await page.getByRole('button', { name: 'Use this envelope' }).click();
    const code = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)).code, HANDOFF);
    expect(code).toMatch(/^cream\.linen\.seal-[A-Za-z0-9_-]{16}\.classic$/);
  });

  test('the cut-off and the swap change the outline; a picture with nothing to draw says so', async ({ page, request }) => {
    await signedIn(page, request);
    await openSealTab(page);
    // a dark circle on white, made in the page so no fixture file is needed
    const jpeg = await page.evaluate(() => {
      const c = document.createElement('canvas'); c.width = 240; c.height = 160;
      const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 240, 160); x.fillStyle = '#333'; x.beginPath(); x.arc(120, 80, 60, 0, 7); x.fill();
      return c.toDataURL('image/jpeg', 0.95).split(',')[1];
    });
    await page.locator('#own-seal-file').setInputFiles({ name: 'dot.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(jpeg, 'base64') });
    const preview = page.getByRole('img', { name: 'How your seal will look' }).locator('path');
    await expect(preview).toHaveAttribute('d', /^M/);
    const dark = await preview.getAttribute('d');

    await page.getByLabel('Swap shape and background').check();   // now the white is the shape
    await expect(preview).not.toHaveAttribute('d', dark);
    await page.getByLabel('Swap shape and background').uncheck();

    await page.getByLabel('Darkness cut-off').fill('12');          // nothing is that dark
    await expect(page.getByRole('alert').filter({ hasText: 'Nothing was found to draw' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save this seal' })).toBeDisabled();
  });

  test('a picture that is too big or not a picture is refused in the browser', async ({ page, request }) => {
    await signedIn(page, request);
    await openSealTab(page);
    await page.locator('#own-seal-file').setInputFiles({ name: 'big.png', mimeType: 'image/png', buffer: Buffer.alloc(1_100_000, 1) });
    await expect(page.getByRole('alert').filter({ hasText: 'over 1 MB' })).toBeVisible();
    await page.locator('#own-seal-file').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
    await expect(page.getByRole('alert').filter({ hasText: 'PNG, JPG, WebP or SVG' })).toBeVisible();
    await page.locator('#own-seal-file').setInputFiles({ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('not really a png') });
    await expect(page.getByRole('alert').filter({ hasText: 'could not be read' })).toBeVisible();
    expect((await (await request.get(`${API}/seals/mine`, { headers: { 'X-Session-Token': await page.evaluate(() => localStorage.getItem('sessionToken')) } })).json()).seal).toBeNull();
  });

  test('delete: the choice goes, the design falls back to the flame, and a later visit finds nothing saved', async ({ page, request }) => {
    await signedIn(page, request);
    await openSealTab(page);
    await saveStar(page);
    await page.getByRole('button', { name: 'Delete my seal' }).click();
    await expect(page.getByText('Your seal is deleted.')).toBeVisible();
    await expect(page.getByRole('radio', { name: 'Your seal' })).toHaveCount(0);
    await expect(page.getByRole('radio', { name: 'Flame' })).toBeChecked();
    await page.reload();
    await page.getByRole('tab', { name: 'Seal' }).click();
    await expect(page.getByRole('radio', { name: 'Your seal' })).toHaveCount(0);
  });

  test('a recipient can report a seal of someone else; enough different people switch it off and the flame shows instead', async ({ page, request }) => {
    const owner = await newUser(request);
    const SEAL = 'M30 30L70 30L70 70L30 70Z';
    const saved = (await (await request.post(`${API}/seals`, { headers: owner.headers, data: { pathD: SEAL } })).json()).seal;
    const m = await createMessage(request, { body: { envelope: `cream.dots.seal-${saved.id}.classic` }, headers: owner.headers });
    const reportFrom = (ip) => request.post(`${API}/seals/report`, { headers: { 'CF-Connecting-IP': ip }, data: { sealId: saved.id } });

    await page.goto(`/m/${m.token}`);
    await expect(page.locator('.nbe .seal-half.r path.wax-glyph')).toHaveAttribute('d', SEAL);
    await page.getByRole('button', { name: 'Report this seal' }).click();
    const dialog = page.getByRole('dialog', { name: 'Report this seal' });
    await expect(dialog).toBeVisible();
    await expectCentred(page);
    await dialog.getByLabel('What is wrong?').fill('It is misleading');
    await dialog.getByRole('button', { name: 'Send report' }).click();
    await expect(page.getByText('Thank you. The report was sent.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Report this seal' })).toHaveCount(0);   // it was reported once from here

    expect((await reportFrom(randomIp())).status()).toBe(200);
    expect((await reportFrom(randomIp())).status()).toBe(200);   // the third different person
    await page.reload();
    await expect(page.getByRole('button', { name: 'Break the seal to open the envelope' })).toBeVisible();
    await expect(page.locator('.nbe .seal-half.r path.wax-glyph')).not.toHaveAttribute('d', SEAL);   // the flame
    await expect(page.getByRole('button', { name: 'Report this seal' })).toHaveCount(0);
  });

  test('a built-in seal has no report link; the dialog closes with Escape and Cancel without sending anything', async ({ page, request }) => {
    const plain = await envelopeMessage(request);
    await page.goto(`/m/${plain.token}`);
    await expect(page.getByRole('button', { name: 'Break the seal to open the envelope' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Report this seal' })).toHaveCount(0);

    const owner = await newUser(request);
    const saved = (await (await request.post(`${API}/seals`, { headers: owner.headers, data: { pathD: 'M30 30L70 30L70 70L30 70Z' } })).json()).seal;
    const m = await createMessage(request, { body: { envelope: `cream.dots.seal-${saved.id}.classic` }, headers: owner.headers });
    const sent = [];
    page.on('request', (r) => { if (r.url().includes('/seals/report')) sent.push(r.url()); });
    await page.goto(`/m/${m.token}`);
    await page.getByRole('button', { name: 'Report this seal' }).click();
    await expect(page.getByRole('dialog', { name: 'Report this seal' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button', { name: 'Report this seal' }).click();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(sent).toEqual([]);
  });

  test('the owner of a switched-off seal is told in Studio, and it is not offered any more', async ({ page, request }) => {
    const owner = await signedIn(page, request);
    await request.post(`${API}/seals`, { headers: owner.headers, data: { pathD: 'M30 30L70 30L70 70L30 70Z' } }).then((r) => r.json()).then(async ({ seal }) => {
      for (let i = 0; i < 3; i++) await request.post(`${API}/seals/report`, { headers: { 'CF-Connecting-IP': randomIp() }, data: { sealId: seal.id } });
    });
    await openSealTab(page);
    await expect(page.getByRole('alert').filter({ hasText: 'switched off' })).toBeVisible();
    await expect(page.getByRole('radio', { name: 'Your seal' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Delete my seal' }).click();
    await expect(page.getByText('Your seal is deleted.')).toBeVisible();
  });

  test('sent with a message: the sender stamps it, a recipient who is not signed in sees the same mark, and a stranger cannot use it', async ({ page, request, browser }) => {
    const user = await signedIn(page, request);
    const saved = (await (await request.post(`${API}/seals`, { headers: user.headers, data: { pathD: 'M30 30L70 30L70 70L30 70Z' } })).json()).seal;
    await page.addInitScript((code) => {
      if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('nb-envelope-design', JSON.stringify({ code, at: Date.now() })); }
    }, `cream.linen.seal-${saved.id}.classic`);
    await page.goto('/create');
    await page.fill('textarea[placeholder="Enter your secret message..."]', 'Sealed with my own mark');
    await page.fill('input[placeholder="Enter a strong password"]', 'Sender-pass-123!');
    await page.click('button:has-text("Encrypt & Create Link")');
    await expect(page.getByText('Envelope sealed.')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.nbe .seal-half.r path.wax-glyph')).toHaveAttribute('d', 'M30 30L70 30L70 70L30 70Z');   // the sender's own stamping shows it
    const url = await page.locator('input[readonly]').first().inputValue();

    const recipient = await (await browser.newContext({ reducedMotion: 'reduce' })).newPage();
    await recipient.addInitScript(quiet);
    await recipient.goto(url);
    await expect(recipient.getByRole('button', { name: 'Break the seal to open the envelope' })).toBeVisible();
    await expect(recipient.locator('.nbe .seal-half.r path.wax-glyph')).toHaveAttribute('d', 'M30 30L70 30L70 70L30 70Z');
    await recipient.context().close();

    // someone else cannot send a message with that seal: the page says so instead of silently dropping it
    const stranger = await (await browser.newContext({ reducedMotion: 'reduce' })).newPage();
    await stranger.addInitScript(([key, code]) => { localStorage.setItem('noteburner_onboarding_complete', 'true'); localStorage.setItem(key, JSON.stringify({ code, at: Date.now() })); }, [HANDOFF, `cream.linen.seal-${saved.id}.classic`]);
    await stranger.goto('/create');
    await stranger.fill('textarea[placeholder="Enter your secret message..."]', 'Not mine');
    await stranger.fill('input[placeholder="Enter a strong password"]', 'Sender-pass-123!');
    await stranger.click('button:has-text("Encrypt & Create Link")');
    await expect(stranger.getByText('That seal is not yours')).toBeVisible({ timeout: 30_000 });
    await stranger.context().close();
  });
});


// ---- Stage 3: the home page highlight ----
const homeSection = (page) => page.getByRole('region', { name: 'Send it in a sealed envelope' });

test.describe('The home page highlight', () => {
  test('announces the feature with real text, and the picture is not downloaded until the section is near', async ({ page }) => {
    const scripts = [];
    page.on('request', (r) => { if (/EnvelopeScene|HomeEnvelope/.test(r.url())) scripts.push(r.url()); });
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();   // the first screen is up
    await expect(homeSection(page).getByText('New', { exact: true })).toBeAttached();
    await expect(homeSection(page).getByRole('button', { name: 'Make an envelope' })).toBeAttached();
    expect(scripts, 'nothing of the envelope is loaded for the first screen').toEqual([]);
    await expect(page.locator('.nbe')).toHaveCount(0);

    await homeSection(page).scrollIntoViewIfNeeded();
    await expect(page.locator('.nbe')).toHaveCount(1);
    expect(scripts.length).toBeGreaterThan(0);
  });

  test('the picture is hidden from assistive technology while the text beside it stays', async ({ page }) => {
    await page.goto('/');
    await homeSection(page).scrollIntoViewIfNeeded();
    await expect(page.locator('.nbe')).toHaveCount(1);
    expect(await page.locator('.nbe').evaluate((el) => !!el.closest('[aria-hidden="true"]'))).toBe(true);
    await expect(homeSection(page).getByRole('heading', { level: 2 })).toHaveText('Send it in a sealed envelope');
  });

  test('the button leaves an envelope on the create page, ready to change', async ({ page }) => {
    await page.goto('/');
    await homeSection(page).getByRole('button', { name: 'Make an envelope' }).click();
    await expect(page).toHaveURL(/\/create$/);
    await expect(page.getByText('Your envelope is ready: Kraft, Linen, Flame')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Change the design' })).toBeVisible();
  });

  test('is in the visitor\'s language', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('noteburner_locale', 'de'));
    await page.goto('/');
    await expect(page.getByRole('region', { name: 'Im versiegelten Umschlag senden' }).getByRole('button', { name: 'Umschlag erstellen' })).toBeAttached();
  });

  test.describe('with motion', () => {
    test.use({ reducedMotion: 'no-preference' });
    test('stamps while it is on screen, and again later', async ({ page }) => {
      test.skip(test.info().project.name !== 'chromium', 'the timing is the same in every engine');
      await page.goto('/');
      await homeSection(page).scrollIntoViewIfNeeded();
      await expect(page.locator('.nbe .envelope.stamping')).toHaveCount(1, { timeout: 10_000 });
      await expect(page.locator('.nbe .envelope.stamping')).toHaveCount(0, { timeout: 10_000 });   // done
      await expect(page.locator('.nbe .envelope.stamping')).toHaveCount(1, { timeout: 10_000 });   // and again
    });
  });

  test.describe('with reduced motion', () => {
    test.use({ reducedMotion: 'reduce' });
    test('stands still: the finished seal, never a stamping', async ({ page }) => {
      await page.goto('/');
      await homeSection(page).scrollIntoViewIfNeeded();
      await expect(page.locator('.nbe')).toHaveCount(1);
      await page.waitForTimeout(1500);
      await expect(page.locator('.nbe .envelope.stamping')).toHaveCount(0);
    });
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

  test('the Initial seal button shows the chosen letter like the other seals\' icons, and its letter box sits right beside it', async ({ page }) => {
    await page.goto('/studio/#cream.linen.flame.classic');
    await page.getByRole('tab', { name: 'Seal' }).click();
    await expect(page.getByLabel('Letter on the seal')).toHaveCount(0);   // only once Initial is chosen
    await pick(page, 'Initial');

    const input = page.getByLabel('Letter on the seal');
    await expect(input).toBeVisible();
    const button = page.locator('label').filter({ has: page.getByRole('radio', { name: 'Initial', exact: true }) });
    const [b, i] = [await button.boundingBox(), await input.boundingBox()];
    expect(Math.abs(b.y - i.y), 'same row').toBeLessThan(2);
    expect(Math.abs(b.height - i.height), 'same height').toBeLessThan(2);
    expect(i.x).toBeGreaterThan(b.x + b.width - 2);                        // right after the button, not below the choices
    expect(i.x - (b.x + b.width)).toBeLessThan(16);

    // the button's own letter is drawn like the other icons (an SVG of the same size) and follows the letter typed
    const icon = button.locator('svg');
    expect((await icon.boundingBox()).width).toBe((await page.locator('label').filter({ has: page.getByRole('radio', { name: 'Flame', exact: true }) }).locator('svg').boundingBox()).width);
    await input.fill('q');
    await expect(icon.locator('text')).toHaveText('Q');
    await expect(page.locator('.nbe .seal-half.r text.wax-glyph')).toHaveText('Q');   // and so does the wax
    await pick(page, 'Flame');
    await expect(page.getByLabel('Letter on the seal')).toHaveCount(0);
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

  test('Files tab: sample files show as a clip when sealed and as pages when opened, with a pager and a tear-up on Download', async ({ page }) => {
    await page.goto('/studio/#cream.linen.flame.classic');
    await page.getByRole('tab', { name: 'Files' }).click();
    await expect(page.locator('.nbe .clip-tag')).toHaveCount(0);   // none yet
    await pick(page, '2 files');
    await expect(page.locator('.nbe [data-page] h3')).toHaveText(['Contract-signed.pdf', 'Door-photo.jpg']);
    const pager = page.getByRole('navigation', { name: 'Pages of the letter' });
    await expect(pager).toContainText('Page 1 of 3');
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(pager).toContainText('Page 2 of 3');

    // a download on the page in view tears it up, drops it from the stack and the count; the clip keeps its count until the letter burns
    await page.locator('.nbe [data-page] .dl').first().click({ force: true });
    await expect(page.getByRole('status').filter({ hasText: 'The page has been torn up' })).toBeVisible();
    await expect(page.locator('.nbe .shreds .strip')).toHaveCount(10);
    await expect(page.locator('.nbe [data-page] h3')).toHaveText(['Door-photo.jpg']);
    await expect(pager).toContainText('Page 2 of 2');

    // sealed: the clip with the original count, page one again, and the torn strips are not repeated by switching views
    await pick(page, 'Sealed');   // the radios are visually hidden: a person clicks the label, so the test does too
    await expect(page.locator('.nbe .clip-tag')).toContainText('2 attachments');
    await pick(page, 'Opened');
    await expect(pager).toContainText('Page 1 of 2');
    await expect(page.locator('.nbe .shreds .strip')).toHaveCount(10);
  });

  test('Files tab: choosing none removes the clip and the pager; nothing is handed back to the create page', async ({ page }) => {
    await page.goto('/studio/#cream.linen.flame.classic');
    await page.getByRole('tab', { name: 'Files' }).click();
    await pick(page, '3 files');
    await expect(page.locator('.nbe .clip-tag')).toContainText('3 attachments');
    await pick(page, 'None');
    await expect(page.locator('.nbe .clip-tag')).toHaveCount(0);
    await expect(page.getByRole('navigation', { name: 'Pages of the letter' })).toHaveCount(0);
    await pick(page, '1 file');
    await page.getByRole('button', { name: 'Use this envelope' }).click();
    expect(await stored(page)).toBe('cream.linen.flame.classic');   // only the design code: the sample files are a preview
  });

  test('Files tab: Preview as recipient opens the pages, pages turn, and Burn it now takes every page', async ({ page }) => {
    await page.goto('/studio/#cream.linen.flame.classic');
    await page.getByRole('tab', { name: 'Files' }).click();
    await pick(page, '3 files');
    await page.getByRole('button', { name: 'Preview as recipient' }).click();
    await page.getByRole('button', { name: 'Break the seal to open the envelope' }).click({ force: true });
    const pager = page.getByRole('navigation', { name: 'Pages of the letter' });
    await expect(pager).toContainText('Page 1 of 4');
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(pager).toContainText('Page 2 of 4');
    await page.getByRole('button', { name: 'Burn it now' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Burned' })).toBeVisible();
    await expect(pager).toHaveCount(0);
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
      await page.getByRole('tab', { name: 'Files' }).click();
      await page.locator('label').filter({ has: page.getByRole('radio', { name: '2 files', exact: true }) }).click();
      await scan(page, 'studio files with sample pages');
      await page.getByRole('tab', { name: 'Paper' }).click();
      await page.locator('label').filter({ has: page.getByRole('radio', { name: 'Custom', exact: true }) }).click();
      await scan(page, 'colour wheel');
      await page.getByRole('button', { name: 'Cancel' }).click();
      await page.getByRole('button', { name: 'Preview as recipient' }).click();
      await scan(page, 'studio preview');
    });

    test('Studio: your own seal, signed out, signed in, with a picture to trace, and saved', async ({ page, request }) => {
      await openSealTab(page);
      await scan(page, 'own seal, signed out');
      await signedIn(page, request);
      await page.reload();   // (the same address again would not run the new start-up script)
      await page.getByRole('tab', { name: 'Seal' }).click();
      await expect(page.locator('#own-seal-file')).toBeAttached();   // visually hidden: the label is the control
      await scan(page, 'own seal, signed in');
      await page.locator('#own-seal-file').setInputFiles(svgFile);
      await expect(page.getByRole('img', { name: 'How your seal will look' })).toBeVisible();
      await scan(page, 'own seal, preview');
      await page.getByRole('button', { name: 'Save this seal' }).click();
      await expect(page.getByText('Your seal is saved and chosen.')).toBeVisible();
      await scan(page, 'own seal, saved');
    });

    test('the home page with its envelope section', async ({ page }) => {
      await page.goto('/');
      await homeSection(page).scrollIntoViewIfNeeded();
      await expect(page.locator('.nbe')).toHaveCount(1);
      await scan(page, 'home page');
    });

    test('a seal of someone else with its report dialog', async ({ page, request }) => {
      const owner = await newUser(request);
      const saved = (await (await request.post(`${API}/seals`, { headers: owner.headers, data: { pathD: 'M30 30L70 30L70 70L30 70Z' } })).json()).seal;
      const m = await createMessage(request, { body: { envelope: `cream.dots.seal-${saved.id}.classic` }, headers: owner.headers });
      await page.goto(`/m/${m.token}`);
      await expect(page.getByRole('button', { name: 'Report this seal' })).toBeVisible();
      await scan(page, 'sealed with a seal of your own');
      await page.getByRole('button', { name: 'Report this seal' }).click();
      await expect(page.getByRole('dialog', { name: 'Report this seal' })).toBeVisible();
      await scan(page, 'report dialog');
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
