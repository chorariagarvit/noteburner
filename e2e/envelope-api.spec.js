/**
 * The envelope design code (docs/ENVELOPE_DESIGN.md): accepted on create, returned by /meta before the password,
 * refused when it is not on the allow-lists, and null for plain and older messages. API only, so Chromium only.
 */
import { test, expect } from './fixtures.js';
import { API, IV, createMessage, newUser, newApiKey, randomIp } from './api-helpers.js';

test.beforeEach(async ({}, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', 'API tests are browser independent');
});

const meta = async (request, m) => (await request.get(`${API}/messages/${m.token}/meta`)).json();

test.describe('Envelope on a message', () => {
  test('a design code is stored and /meta returns it before the password', async ({ request }) => {
    const m = await createMessage(request, { body: { envelope: 'cream.holo.initial-M.slab' } });
    expect((await meta(request, m)).envelope).toBe('cream.holo.initial-M.slab');
  });

  test('a custom paper colour is accepted', async ({ request }) => {
    const m = await createMessage(request, { body: { envelope: 'custom-c9a27a.plain.flame.classic' } });
    expect((await meta(request, m)).envelope).toBe('custom-c9a27a.plain.flame.classic');
  });

  test('a message without an envelope has envelope null', async ({ request }) => {
    const m = await createMessage(request);
    expect((await meta(request, m)).envelope).toBeNull();
  });

  test('an empty envelope is treated as none', async ({ request }) => {
    const m = await createMessage(request, { body: { envelope: '' } });
    expect((await meta(request, m)).envelope).toBeNull();
  });

  for (const bad of ['kraft.linen.flame', 'nope.linen.flame.classic', 'kraft.linen.seal-abc.classic', 'kraft.linen.initial-m.classic', '<script>alert(1)</script>', 'x'.repeat(65), 7, {}]) {
    test(`refuses ${JSON.stringify(bad).slice(0, 40)}`, async ({ request }) => {
      const res = await request.post(`${API}/messages`, {
        data: { encryptedData: 'AAAA', iv: Buffer.alloc(16).toString('base64'), salt: Buffer.alloc(16).toString('base64'), expiresIn: 3600, envelope: bad }
      });
      expect(res.status()).toBe(400);
      expect((await res.json()).code).toBe('INVALID_ENVELOPE');
    });
  }

  test('the envelope changes nothing about opening: the message still opens once and is gone', async ({ request }) => {
    const m = await createMessage(request, { body: { envelope: 'kraft.linen.flame.classic' } });
    const first = await request.get(`${API}/messages/${m.token}`, { headers: { 'X-Auth-Tag': m.authTag } });
    expect(first.status()).toBe(200);
    const again = await request.get(`${API}/messages/${m.token}/meta`);
    expect([404, 410]).toContain(again.status());
  });
});

// ---- Stage 4: every link of a group, and the API ----
const group = (request, extra = {}) =>
  request.post(`${API}/messages/group`, { headers: { 'CF-Connecting-IP': randomIp() }, data: { encryptedData: 'group-cipher-text', iv: IV, salt: IV, recipientCount: 3, ...extra } });
const v1Create = (request, key, extra = {}) =>
  request.post(`${API}/v1/messages`, { headers: key.headers, data: { encryptedData: 'api-cipher-text', iv: IV, salt: IV, ...extra } });

test.describe('Envelope on a group message', () => {
  test('every link carries the same envelope before the password', async ({ request }) => {
    const res = await group(request, { envelope: 'blush.stars.flower.handwritten' });
    expect(res.status(), await res.text()).toBe(201);
    const { links } = await res.json();
    expect(links).toHaveLength(3);
    for (const link of links) {
      expect(await meta(request, link)).toMatchObject({ envelope: 'blush.stars.flower.handwritten', attachments: 0, sealPath: null });
    }
  });

  test('a bad design is refused and no group is made; no envelope means none', async ({ request }) => {
    for (const envelope of ['nonsense', 'kraft.linen.flame', 'kraft.linen.seal-abc.classic', 42, { a: 1 }]) {
      const res = await group(request, { envelope });
      expect(res.status(), JSON.stringify(envelope)).toBe(400);
      expect((await res.json()).code).toBe('INVALID_ENVELOPE');
    }
    const plain = await (await group(request)).json();
    expect((await meta(request, plain.links[0])).envelope).toBeNull();
  });
});

test.describe('Envelope in the API v1', () => {
  test('is accepted, shown to the recipient before the password and returned in the message details', async ({ request }) => {
    const key = await newApiKey(request, await newUser(request));
    const res = await v1Create(request, key, { envelope: 'midnight.sheen.key.slab' });
    expect(res.status(), await res.text()).toBe(201);
    const created = await res.json();
    expect(await meta(request, created)).toMatchObject({ envelope: 'midnight.sheen.key.slab' });
    const details = await (await request.get(`${API}/v1/messages/${created.token}`, { headers: key.headers })).json();
    expect(details.message.envelope).toBe('midnight.sheen.key.slab');
  });

  test('a bad design is a 400 INVALID_ENVELOPE; without one the message is plain', async ({ request }) => {
    const key = await newApiKey(request, await newUser(request));
    for (const envelope of ['nope', 'kraft.linen.flame.classic.extra', 'x'.repeat(65), 7]) {
      const res = await v1Create(request, key, { envelope });
      expect(res.status(), JSON.stringify(envelope)).toBe(400);
      expect((await res.json()).code).toBe('INVALID_ENVELOPE');
    }
    const plain = await (await v1Create(request, key)).json();
    expect((await meta(request, plain)).envelope).toBeNull();
  });
});
