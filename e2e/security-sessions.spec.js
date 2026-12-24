/** Sessions and login guessing. API only, Chromium only. */
import { test, expect } from './fixtures.js';
import { API, PASSWORD, d1, newUser, randomIp } from './api-helpers.js';

test.beforeEach(async ({}, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', 'API tests are browser independent');
});

const me = async (request, token) => (await request.get(`${API}/auth/me`, { headers: { 'X-Session-Token': token } })).status();
const login = (request, email, password, ip) => request.post(`${API}/auth/login`, { headers: { 'CF-Connecting-IP': ip }, data: { email, password } });

test('logging out ends the sessions refreshed from the same login, and no others', async ({ request }) => {
  const user = await newUser(request);
  const other = (await (await login(request, user.email, PASSWORD, randomIp())).json()).sessionToken;
  const copy = (await (await request.post(`${API}/auth/refresh`, { headers: user.headers })).json()).sessionToken;
  expect((await request.post(`${API}/auth/logout`, { headers: user.headers })).status()).toBe(200);
  expect(await me(request, copy)).toBe(401);
  expect(await me(request, other)).toBe(200);
});

test('one address cannot go on failing, and the lock grows when the failures carry on', async ({ request }) => {
  const user = await newUser(request);
  const stranger = randomIp();
  for (let i = 0; i < 8; i++) expect((await login(request, user.email, `wrong-${i}`, stranger)).status()).toBe(401);
  const row = () => d1(`SELECT failed_login_attempts AS n, locked_until FROM users WHERE id = '${user.userId}'`, { json: true })[0];
  expect(row().n, 'only the first five were counted').toBe(5);
  d1(`UPDATE users SET failed_login_attempts = 9, locked_until = NULL WHERE id = '${user.userId}'`);
  await login(request, user.email, 'wrong-again', randomIp());
  const minutes = (new Date(row().locked_until) - Date.now()) / 60000;
  expect(minutes).toBeGreaterThan(29);
});

test('deleting an account allows only a few password attempts', async ({ request }) => {
  const user = await newUser(request);
  const attempt = () => request.delete(`${API}/auth/account`, { headers: user.headers, data: { password: 'not-it' } });
  for (let i = 0; i < 5; i++) expect((await attempt()).status()).toBe(403);
  expect((await attempt()).status()).toBe(429);
});
