/**
 * The envelope design code (docs/ENVELOPE_DESIGN.md): accepted on create, returned by /meta before the password,
 * refused when it is not on the allow-lists, and null for plain and older messages. API only, so Chromium only.
 */
import { test, expect } from './fixtures.js';
import { API, createMessage } from './api-helpers.js';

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
