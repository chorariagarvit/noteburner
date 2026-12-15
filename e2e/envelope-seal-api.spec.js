/**
 * A user's own envelope seal (docs/ENVELOPE_DESIGN.md, "Your own seal"): who may save one, what is accepted,
 * one per account, how a message points at it and what a recipient gets back. API only, so Chromium only.
 */
import { test, expect } from './fixtures.js';
import { API, IV, createMessage, newUser, newApiKey, randomIp } from './api-helpers.js';

test.beforeEach(async ({}, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', 'API tests are browser independent');
});

const SQUARE = 'M20 20L80 20L80 80L20 80Z';
const STAR = 'M50 10L61 38L90 38L67 56L75 86L50 68L25 86L33 56L10 38L39 38Z';
const save = (request, user, pathD) => request.post(`${API}/seals`, { headers: user.headers, data: { pathD } });
const meta = async (request, m) => (await request.get(`${API}/messages/${m.token}/meta`)).json();
const sealed = (request, user, id, headers = user?.headers ?? {}) =>
  createMessage(request, { body: { envelope: `cream.dots.seal-${id}.classic` }, headers });

test.describe('Saving a seal', () => {
  test('needs a login and a confirmed email', async ({ request }) => {
    expect((await request.get(`${API}/seals/mine`)).status()).toBe(401);
    expect((await request.post(`${API}/seals`, { data: { pathD: SQUARE } })).status()).toBe(401);
    expect((await request.delete(`${API}/seals/mine`)).status()).toBe(401);
    const unverified = await newUser(request, { verified: false });
    const res = await save(request, unverified, SQUARE);
    expect(res.status()).toBe(403);
    expect((await res.json()).code).toBe('EMAIL_NOT_VERIFIED');
  });

  test('is kept as a plain outline, one per account: saving again replaces it, deleting removes it', async ({ request }) => {
    const user = await newUser(request);
    expect((await (await request.get(`${API}/seals/mine`, { headers: user.headers })).json()).seal).toBeNull();

    const first = await save(request, user, ` ${SQUARE} `);
    expect(first.status()).toBe(201);
    const a = (await first.json()).seal;
    expect(a.pathD).toBe(SQUARE);   // tidied
    expect(a.id).toMatch(/^[A-Za-z0-9_-]{16}$/);

    const second = (await (await save(request, user, STAR)).json()).seal;
    expect(second.id).not.toBe(a.id);
    const mine = (await (await request.get(`${API}/seals/mine`, { headers: user.headers })).json()).seal;
    expect(mine).toMatchObject({ id: second.id, pathD: STAR });

    expect((await request.delete(`${API}/seals/mine`, { headers: user.headers })).status()).toBe(200);
    expect((await (await request.get(`${API}/seals/mine`, { headers: user.headers })).json()).seal).toBeNull();
  });

  test('refuses anything that is not a plain outline inside the box', async ({ request }) => {
    const user = await newUser(request);
    for (const pathD of ['', 'M10 10L90 10<svg onload=x>', 'M10 10A5 5 0 0 1 20 20', 'M10 10L200 10Z', 'L1 1', 'M1 1' + 'L2 2'.repeat(700), 42, null]) {
      const res = await save(request, user, pathD);
      expect(res.status(), String(pathD).slice(0, 40)).toBe(400);
      expect((await res.json()).code).toBe('INVALID_SEAL');
    }
    expect((await (await request.get(`${API}/seals/mine`, { headers: user.headers })).json()).seal).toBeNull();
  });

  test('is limited to three saves a day', async ({ request }) => {
    const user = await newUser(request);
    for (let i = 0; i < 3; i++) expect((await save(request, user, SQUARE)).status()).toBe(201);
    const res = await save(request, user, SQUARE);
    expect(res.status()).toBe(429);
    expect((await res.json()).code).toBe('SEAL_LIMIT');
  });
});

test.describe('A message with a seal of its own', () => {
  test('is accepted from its owner and /meta returns the outline before the password', async ({ request }) => {
    const user = await newUser(request);
    const { id } = (await (await save(request, user, STAR)).json()).seal;
    const m = await sealed(request, user, id);
    expect(await meta(request, m)).toMatchObject({ envelope: `cream.dots.seal-${id}.classic`, sealPath: STAR });
  });

  test('is refused for anyone else: signed out, another account, or an id that does not exist', async ({ request }) => {
    const owner = await newUser(request);
    const { id } = (await (await save(request, owner, STAR)).json()).seal;
    const other = await newUser(request);
    const sendAs = async (user, seal) => {   // user may be `{}`: signed out
      const { enc } = await createMessage(request, { text: 'probe' });
      return request.post(`${API}/messages`, { headers: user.headers ?? {}, data: { ...enc, expiresIn: 3600, envelope: `cream.dots.seal-${seal}.classic` } });
    };
    expect((await sendAs({}, id)).status()).toBe(403);   // signed out
    const stranger = await sendAs(other, id);
    expect(stranger.status()).toBe(403);
    expect((await stranger.json()).code).toBe('SEAL_NOT_YOURS');
    expect((await sendAs(owner, 'NoSuchSeal012345')).status()).toBe(403);
  });

  test('shows the flame seal once the owner deletes or replaces it', async ({ request }) => {
    const user = await newUser(request);
    const { id: first } = (await (await save(request, user, STAR)).json()).seal;
    const m = await sealed(request, user, first);

    const { id: second } = (await (await save(request, user, SQUARE)).json()).seal;   // replacing makes the old id void
    expect(await meta(request, m)).toMatchObject({ envelope: 'cream.dots.flame.classic', sealPath: null });

    const m2 = await sealed(request, user, second);
    expect(await meta(request, m2)).toMatchObject({ sealPath: SQUARE });
    await request.delete(`${API}/seals/mine`, { headers: user.headers });
    expect(await meta(request, m2)).toMatchObject({ envelope: 'cream.dots.flame.classic', sealPath: null });
  });

  test('a built-in envelope or a plain message carries no outline', async ({ request }) => {
    const m = await createMessage(request, { body: { envelope: 'cream.dots.lock.classic' } });
    expect(await meta(request, m)).toMatchObject({ envelope: 'cream.dots.lock.classic', sealPath: null });
    expect(await meta(request, await createMessage(request))).toMatchObject({ envelope: null, sealPath: null });
  });
});

// ---- Stage 4: your own seal on a group message and through the API ----
test.describe('A seal of your own on a group message and in the API', () => {
  const group = (request, headers, envelope) =>
    request.post(`${API}/messages/group`, { headers: { 'CF-Connecting-IP': randomIp(), ...headers }, data: { encryptedData: 'group-cipher-text', iv: IV, salt: IV, recipientCount: 2, envelope } });

  test('its owner can seal a whole group with it; anyone else is refused', async ({ request }) => {
    const owner = await newUser(request);
    const { id } = (await (await save(request, owner, STAR)).json()).seal;
    const code = `cream.dots.seal-${id}.classic`;

    const ok = await group(request, owner.headers, code);
    expect(ok.status(), await ok.text()).toBe(201);
    for (const link of (await ok.json()).links) expect(await meta(request, link)).toMatchObject({ envelope: code, sealPath: STAR });

    expect((await group(request, {}, code)).status()).toBe(403);                              // signed out
    const stranger = await group(request, (await newUser(request)).headers, code);          // someone else
    expect(stranger.status()).toBe(403);
    expect((await stranger.json()).code).toBe('SEAL_NOT_YOURS');
  });

  test('through the API it works for the key owner only', async ({ request }) => {
    const owner = await newUser(request);
    const { id } = (await (await save(request, owner, SQUARE)).json()).seal;
    const code = `cream.dots.seal-${id}.classic`;
    const mine = await newApiKey(request, owner);
    const other = await newApiKey(request, await newUser(request));
    const body = { encryptedData: 'api-cipher-text', iv: IV, salt: IV, envelope: code };

    const ok = await request.post(`${API}/v1/messages`, { headers: mine.headers, data: body });
    expect(ok.status(), await ok.text()).toBe(201);
    expect(await meta(request, await ok.json())).toMatchObject({ envelope: code, sealPath: SQUARE });

    const refused = await request.post(`${API}/v1/messages`, { headers: other.headers, data: body });
    expect(refused.status()).toBe(403);
    expect((await refused.json()).code).toBe('SEAL_NOT_YOURS');
  });
});
