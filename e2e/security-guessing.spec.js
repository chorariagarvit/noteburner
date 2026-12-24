/**
 * What a stranger can do to someone else's message: guess custom URLs, send wrong passwords and 2FA codes.
 * API only, Chromium only.
 */
import { test, expect } from './fixtures.js';
import { API, IV, d1, randomIp } from './api-helpers.js';

test.beforeEach(async ({}, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', 'API tests are browser independent');
});

const right = Buffer.alloc(32, 1).toString('base64');
const wrong = Buffer.alloc(32, 2).toString('base64');
const uniq = () => Math.random().toString(36).slice(2, 10);
const create = async (request, extra = {}) => {
  const res = await request.post(`${API}/messages`, { headers: { 'CF-Connecting-IP': randomIp() }, data: { encryptedData: 'cipher', iv: IV, salt: IV, authTag: right, ...extra } });
  expect(res.status(), await res.text()).toBe(201);
  return res.json();
};
const open = (request, id, tag, ip = randomIp()) => request.get(`${API}/messages/${id}`, { headers: { 'CF-Connecting-IP': ip, 'X-Auth-Tag': tag } });

test('wrong passwords lock out the guesser of a custom URL and do not destroy the message', async ({ request }) => {
  const { slug } = await create(request, { customSlug: `keep-${uniq()}`, maxPasswordAttempts: 3 });
  const stranger = randomIp();
  for (let i = 0; i < 3; i++) expect((await open(request, slug, wrong, stranger)).status()).toBe(401);
  expect((await open(request, slug, wrong, stranger)).status()).toBe(429);
  expect((await open(request, slug, right, stranger)).status(), 'locked out, even with the right one').toBe(429);
  for (let i = 0; i < 5; i++) await open(request, slug, wrong);
  expect((await open(request, slug, right)).status(), 'the recipient still reads it').toBe(200);
});

test('a random-token link is still destroyed by wrong passwords', async ({ request }) => {
  const { token } = await create(request, { maxPasswordAttempts: 3 });
  expect((await open(request, token, wrong)).status()).toBe(401);
  expect((await open(request, token, wrong)).status()).toBe(401);
  expect((await open(request, token, wrong)).status()).toBe(410);
});

test('looking up custom URLs that do not exist is rationed on meta as well', async ({ request }) => {
  const ip = randomIp();
  const statuses = [];
  for (let i = 0; i < 32; i++) statuses.push((await request.get(`${API}/messages/nothing-${uniq()}/meta`, { headers: { 'CF-Connecting-IP': ip } })).status());
  expect(statuses.filter((s) => s === 404).length).toBe(30);
  expect(statuses.at(-1)).toBe(429);
});

test('opening an expired message by burning it gives its files no grace period', async ({ request }) => {
  const { token, creatorToken } = await create(request);
  d1(`UPDATE messages SET expires_at = ${Date.now() - 1000} WHERE token = '${token}'`);
  const res = await request.delete(`${API}/messages/${token}`, { headers: { 'X-Creator-Token': creatorToken } });
  expect(res.status()).toBe(410);
});
